import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { FloatArray, IndicesArray } from '@babylonjs/core/types';

type Triangle = readonly [Vector3, Vector3, Vector3];
type Bounds = { min: Vector3; max: Vector3 };
type Branch = { bounds: Bounds; children: readonly [Node, Node]; count: number };
type Leaf = { bounds: Bounds; start: number; count: number };
type Node = Branch | Leaf;
type Surface = {
  positions: FloatArray;
  indices: IndicesArray | null;
  faces: Uint32Array;
  root: Node;
};

const LEAF_SIZE = 8;
const MAX_TREE_DEPTH = 32;
const RELATIVE_TOLERANCE = 1e-8;
const surfaces = new WeakMap<AbstractMesh, Surface | null>();

/**
 * Tests triangle surfaces, including contact. Returns undefined for geometry
 * whose rendered triangles cannot be read from its static position buffer.
 */
export function surfacesIntersect(first: AbstractMesh, second: AbstractMesh): boolean | undefined {
  const a = getSurface(first);
  const b = getSurface(second);
  if (!a || !b) {
    return undefined;
  }

  const firstWorld = first.getWorldMatrix();
  const secondWorld = second.getWorldMatrix();
  const firstBounds = new Map<Node, Bounds>();
  const secondBounds = new Map<Node, Bounds>();

  function boundsInWorld(node: Node, matrix: Matrix, cache: Map<Node, Bounds>): Bounds {
    let bounds = cache.get(node);
    if (!bounds) {
      bounds = transformBounds(node.bounds, matrix);
      cache.set(node, bounds);
    }
    return bounds;
  }

  const visit = (firstNode: Node, secondNode: Node): boolean => {
    if (
      !boundsOverlap(
        boundsInWorld(firstNode, firstWorld, firstBounds),
        boundsInWorld(secondNode, secondWorld, secondBounds),
      )
    ) {
      return false;
    }

    if ('start' in firstNode && 'start' in secondNode) {
      for (let i = firstNode.start; i < firstNode.start + firstNode.count; i++) {
        const firstTriangle = readTriangle(a, a.faces[i], firstWorld);
        for (let j = secondNode.start; j < secondNode.start + secondNode.count; j++) {
          const secondTriangle = readTriangle(b, b.faces[j], secondWorld);
          if (trianglesIntersect(firstTriangle, secondTriangle)) {
            return true;
          }
        }
      }
      return false;
    }

    if (
      'children' in firstNode &&
      (!('children' in secondNode) || firstNode.count >= secondNode.count)
    ) {
      return firstNode.children.some((child) => visit(child, secondNode));
    }
    return 'children' in secondNode && secondNode.children.some((child) => visit(firstNode, child));
  };

  return visit(a.root, b.root);
}

function getSurface(mesh: AbstractMesh): Surface | null {
  // Base positions do not describe animated or thin-instanced surfaces.
  if (
    mesh.skeleton ||
    mesh.morphTargetManager ||
    mesh.hasThinInstances ||
    mesh.subMeshes?.some((part) => {
      const material = part.getMaterial(false);
      return material && material.fillMode !== Constants.MATERIAL_TriangleFillMode;
    })
  ) {
    return null;
  }
  const cached = surfaces.get(mesh);
  if (cached !== undefined) {
    return cached;
  }

  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const indices = mesh.getIndices();
  const count = Math.floor((indices?.length || (positions?.length ?? 0) / 3) / 3);
  if (!positions || !count) {
    surfaces.set(mesh, null);
    return null;
  }

  const faces = new Uint32Array(count);
  const faceBounds = new Float64Array(count * 6);
  for (let face = 0; face < count; face++) {
    faces[face] = face;
    const start = face * 3;
    const a = (indices?.[start] ?? start) * 3;
    const b = (indices?.[start + 1] ?? start + 1) * 3;
    const c = (indices?.[start + 2] ?? start + 2) * 3;
    for (let axis = 0; axis < 3; axis++) {
      faceBounds[face * 6 + axis] = Math.min(
        positions[a + axis],
        positions[b + axis],
        positions[c + axis],
      );
      faceBounds[face * 6 + 3 + axis] = Math.max(
        positions[a + axis],
        positions[b + axis],
        positions[c + axis],
      );
    }
  }
  const surface = {
    positions,
    indices: indices?.length ? indices : null,
    faces,
    root: buildTree(faces, faceBounds, 0, count, 0),
  };
  surfaces.set(mesh, surface);
  return surface;
}

function buildTree(
  faces: Uint32Array,
  faceBounds: Float64Array,
  start: number,
  end: number,
  depth: number,
): Node {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = start; i < end; i++) {
    const offset = faces[i] * 6;
    for (let axis = 0; axis < 3; axis++) {
      low[axis] = Math.min(low[axis], faceBounds[offset + axis]);
      high[axis] = Math.max(high[axis], faceBounds[offset + 3 + axis]);
    }
  }
  const bounds = { min: Vector3.FromArray(low), max: Vector3.FromArray(high) };
  const count = end - start;
  if (count <= LEAF_SIZE || depth === MAX_TREE_DEPTH) {
    return { bounds, start, count };
  }

  const spans = high.map((value, axis) => value - low[axis]);
  const axis = spans.indexOf(Math.max(...spans));
  const split = low[axis] + high[axis];
  let middle = start;
  for (let i = start; i < end; i++) {
    const offset = faces[i] * 6 + axis;
    if (faceBounds[offset] + faceBounds[offset + 3] < split) {
      const face = faces[i];
      faces[i] = faces[middle];
      faces[middle++] = face;
    }
  }
  if (middle === start || middle === end) {
    middle = start + Math.floor(count / 2);
  }
  return {
    bounds,
    count,
    children: [
      buildTree(faces, faceBounds, start, middle, depth + 1),
      buildTree(faces, faceBounds, middle, end, depth + 1),
    ],
  };
}

function transformBounds({ min, max }: Bounds, matrix: Matrix): Bounds {
  const center = Vector3.TransformCoordinates(Vector3.Center(min, max), matrix);
  const half = max.subtract(min).scaleInPlace(0.5);
  const m = matrix.m;
  const extent = new Vector3(
    Math.abs(m[0]) * half.x + Math.abs(m[4]) * half.y + Math.abs(m[8]) * half.z,
    Math.abs(m[1]) * half.x + Math.abs(m[5]) * half.y + Math.abs(m[9]) * half.z,
    Math.abs(m[2]) * half.x + Math.abs(m[6]) * half.y + Math.abs(m[10]) * half.z,
  );
  return { min: center.subtract(extent), max: center.add(extent) };
}

function boundsOverlap(a: Bounds, b: Bounds): boolean {
  // Keep the hierarchy conservative for contacts near the SAT tolerance.
  const span = Math.max(a.min.subtract(a.max).length(), b.min.subtract(b.max).length());
  const margin = RELATIVE_TOLERANCE * span;
  return (
    a.max.x + margin >= b.min.x &&
    a.min.x - margin <= b.max.x &&
    a.max.y + margin >= b.min.y &&
    a.min.y - margin <= b.max.y &&
    a.max.z + margin >= b.min.z &&
    a.min.z - margin <= b.max.z
  );
}

function readTriangle({ positions, indices }: Surface, face: number, matrix: Matrix): Triangle {
  const start = face * 3;
  function vertex(offset: number): Vector3 {
    const i = start + offset;
    const position = Vector3.FromArray(positions, (indices?.[i] ?? i) * 3);
    return Vector3.TransformCoordinates(position, matrix);
  }
  return [vertex(0), vertex(1), vertex(2)];
}

function trianglesIntersect(a: Triangle, b: Triangle): boolean {
  const edgesA = [a[1].subtract(a[0]), a[2].subtract(a[1]), a[0].subtract(a[2])];
  const edgesB = [b[1].subtract(b[0]), b[2].subtract(b[1]), b[0].subtract(b[2])];
  const normalA = Vector3.Cross(edgesA[0], edgesA[1]);
  const normalB = Vector3.Cross(edgesB[0], edgesB[1]);
  if (!normalA.lengthSquared() || !normalB.lengthSquared()) {
    return false;
  }

  // The separating axis test projects the triangles onto face normals and
  // cross products of edges. In-plane edge normals also handle coplanar faces.
  const relativeB = [b[0].subtract(a[0]), b[1].subtract(a[0]), b[2].subtract(a[0])];
  const tolerance =
    RELATIVE_TOLERANCE *
    Math.max(...edgesA.map((edge) => edge.length()), ...edgesB.map((edge) => edge.length()));
  function separates(axis: Vector3): boolean {
    const a1 = Vector3.Dot(edgesA[0], axis);
    const a2 = -Vector3.Dot(edgesA[2], axis);
    const b0 = Vector3.Dot(relativeB[0], axis);
    const b1 = Vector3.Dot(relativeB[1], axis);
    const b2 = Vector3.Dot(relativeB[2], axis);
    const margin = tolerance * axis.length();
    return (
      Math.max(0, a1, a2) + margin < Math.min(b0, b1, b2) ||
      Math.max(b0, b1, b2) + margin < Math.min(0, a1, a2)
    );
  }

  return (
    !separates(normalA) &&
    !separates(normalB) &&
    edgesA.every((first) => edgesB.every((second) => !separates(Vector3.Cross(first, second)))) &&
    edgesA.every((edge) => !separates(Vector3.Cross(normalA, edge))) &&
    edgesB.every((edge) => !separates(Vector3.Cross(normalB, edge)))
  );
}

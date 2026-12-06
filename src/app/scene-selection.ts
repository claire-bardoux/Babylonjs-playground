import '@babylonjs/core/Culling/ray';
import { SelectionOutlineLayer } from '@babylonjs/core/Layers/selectionOutlineLayer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';
import { createSceneObject, type SceneObject } from './scene-object';

function getGltfPointers(node: Node): readonly string[] {
  const metadata: { gltf?: { pointers?: unknown } } | undefined = node._internalMetadata;
  const pointers = metadata?.gltf?.pointers;
  return Array.isArray(pointers)
    ? pointers.filter((pointer): pointer is string => typeof pointer === 'string')
    : [];
}

/** Groups GLB primitives and draws the selection and collision contours. */
export class SceneSelection {
  private readonly outline: SelectionOutlineLayer;
  private readonly collisionOutline: SelectionOutlineLayer;
  private readonly selectionColor: Color3;
  private readonly placementColor = Color3.FromHexString('#42E887');
  private readonly objectsByMesh = new Map<AbstractMesh, SceneObject>();
  private selected?: SceneObject;
  private highlighted = new Set<SceneObject>();

  constructor(scene: Scene) {
    this.outline = new SelectionOutlineLayer('selection', scene);
    this.selectionColor = this.outline.outlineColor;
    this.outline.occlusionStrength = 0.1;
    this.collisionOutline = new SelectionOutlineLayer('collisions', scene);
    this.collisionOutline.outlineColor = Color3.FromHexString('#FF718D');
    this.collisionOutline.outlineThickness = 6;
    this.collisionOutline.occlusionStrength = 0.1;
  }

  setMeshes(meshes: readonly AbstractMesh[], skinnedNodes?: ReadonlySet<Node>): SceneObject[] {
    this.select(undefined);
    this.setCollisions(new Set());
    this.objectsByMesh.clear();

    const meshesByObject = new Map<TransformNode, AbstractMesh[]>();
    for (const mesh of meshes) {
      const root = skinnedNodes?.has(mesh) ? mesh : this.getObjectNode(mesh);
      const parts = meshesByObject.get(root);
      if (parts) {
        parts.push(mesh);
      } else {
        meshesByObject.set(root, [mesh]);
      }
    }

    const parents = new Set<Node>();
    for (const root of meshesByObject.keys()) {
      for (let parent = root.parent; parent; parent = parent.parent) {
        parents.add(parent);
      }
    }

    return Array.from(meshesByObject, ([root, parts]) => {
      const object = createSceneObject(
        root,
        parts,
        !parents.has(root) &&
          parts.every((mesh) => !skinnedNodes?.has(mesh) && mesh.skeleton == null),
      );
      for (const part of parts) {
        this.objectsByMesh.set(part, object);
      }
      return object;
    });
  }

  fromMesh(mesh: AbstractMesh | null | undefined): SceneObject | undefined {
    return mesh ? this.objectsByMesh.get(mesh) : undefined;
  }

  select(object: SceneObject | undefined): void {
    if (object !== this.selected) {
      this.selected = object;
      this.updateSelection();
    }
  }

  setPlacing(placing: boolean): void {
    this.outline.outlineColor = placing ? this.placementColor : this.selectionColor;
  }

  setCollisions(objects: Set<SceneObject>): void {
    if (
      objects.size === this.highlighted.size &&
      [...objects].every((item) => this.highlighted.has(item))
    ) {
      return;
    }
    this.highlighted = objects;
    this.collisionOutline.clearSelection();
    for (const item of objects) {
      this.collisionOutline.addSelection(item.meshes);
    }
    this.updateSelection();
  }

  dispose(): void {
    this.setMeshes([]);
    this.collisionOutline.dispose();
    this.outline.dispose();
  }

  private updateSelection(): void {
    this.outline.clearSelection();
    if (this.selected && !this.highlighted.has(this.selected)) {
      this.outline.addSelection(this.selected.meshes);
    }
  }

  private getObjectNode(mesh: AbstractMesh): TransformNode {
    const pointers = getGltfPointers(mesh);
    const isGltfNode = pointers.some((pointer) => /^\/nodes\/\d+$/.test(pointer));
    const isGltfPrimitive = pointers.some((pointer) =>
      /^\/meshes\/\d+\/primitives\/\d+$/.test(pointer),
    );
    const parent = mesh.parent;
    if (isGltfPrimitive && !isGltfNode && parent && 'setAbsolutePosition' in parent) {
      return parent as TransformNode;
    }
    return mesh;
  }
}

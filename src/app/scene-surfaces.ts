import { Ray } from '@babylonjs/core/Culling/ray';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateLines } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import '@babylonjs/core/Rendering/boundingBoxRenderer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { SUPPORT_TOLERANCE } from './scene-object';

const DOWN = new Vector3(0, -1, 0);

/** Samples the actual upper surface instead of the bounding box over a hole. */
export function surfaceHeightAt(
  mesh: AbstractMesh,
  x: number,
  z: number,
  maxHeight: number,
  wantPedagogie = true,
): number | undefined {
  const { minimumWorld, maximumWorld } = mesh.getBoundingInfo().boundingBox;
  if (x < minimumWorld.x || x > maximumWorld.x || z < minimumWorld.z || z > maximumWorld.z) {
    if (wantPedagogie) {
      drawSurfaceProbe(mesh, x, z, maxHeight, minimumWorld.y - 0.1, Color3.Red());
    }
    return undefined;
  }
  const ray = new Ray(new Vector3(x, maxHeight + SUPPORT_TOLERANCE, z), DOWN);
  const hit = ray.intersectsMesh(mesh);
  const height =
    hit.pickedPoint && Math.abs(hit.getNormal(true, false)?.y ?? 0) > 0.95
      ? hit.pickedPoint.y
      : undefined;
  if (wantPedagogie) {
    const color = height === undefined ? new Color3(1, 0.55, 0) : Color3.Green();
    drawSurfaceProbe(mesh, x, z, maxHeight, height ?? minimumWorld.y - 0.1, color);
  }
  return height;
}

function drawSurfaceProbe(
  mesh: AbstractMesh,
  x: number,
  z: number,
  maxHeight: number,
  endY: number,
  color: Color3,
): void {
  mesh.showBoundingBox = true;
  const line = CreateLines(
    'surface-probe',
    {
      points: [new Vector3(x, maxHeight + SUPPORT_TOLERANCE, z), new Vector3(x, endY, z)],
    },
    mesh.getScene(),
  );
  line.color = color;
  line.isPickable = false;
  line.setParent(mesh);
}

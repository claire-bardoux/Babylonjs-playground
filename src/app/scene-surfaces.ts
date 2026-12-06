import { Ray } from '@babylonjs/core/Culling/ray';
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
): number | undefined {
  const { minimumWorld, maximumWorld } = mesh.getBoundingInfo().boundingBox;
  if (x < minimumWorld.x || x > maximumWorld.x || z < minimumWorld.z || z > maximumWorld.z) {
    return undefined;
  }
  const ray = new Ray(new Vector3(x, maxHeight + SUPPORT_TOLERANCE, z), DOWN);
  const hit = ray.intersectsMesh(mesh);
  if (hit.pickedPoint && Math.abs(hit.getNormal(true, false)?.y ?? 0) > 0.95) {
    return hit.pickedPoint.y;
  }
  return undefined;
}

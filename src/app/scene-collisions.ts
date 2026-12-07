import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import {
  getObjectBounds,
  SUPPORT_TOLERANCE,
  type ObjectBounds,
  type SceneObject,
} from './scene-object';
import { surfaceHeightAt } from './scene-surfaces';
import { surfacesIntersect } from './scene-surface-intersection';

/** Tracks contact pairs that have been evaluated during placement. */
export class SceneCollisions {
  private readonly bounds = new Map<SceneObject, ObjectBounds>();
  private readonly contacts = new Map<SceneObject, Set<SceneObject>>();
  private readonly unsupported = new Set<SceneObject>();

  setObjects(objects: readonly SceneObject[]): void {
    this.bounds.clear();
    this.contacts.clear();
    this.unsupported.clear();
    for (const object of objects) {
      this.bounds.set(object, getObjectBounds(object));
    }
  }

  isUnsupported(object: SceneObject): boolean {
    return this.unsupported.has(object);
  }

  isColliding(object: SceneObject): boolean {
    return this.contacts.has(object);
  }

  // Comprendre obligatoirement ça
  update(moved: SceneObject, unsupported: boolean): Set<SceneObject> {
    const movedBounds = getObjectBounds(moved);
    this.bounds.set(moved, movedBounds);
    if (unsupported) {
      this.unsupported.add(moved);
    } else {
      this.unsupported.delete(moved);
    }

    for (const previous of this.contacts.get(moved) ?? []) {
      const related = this.contacts.get(previous);
      related?.delete(moved);
      if (related?.size === 0) {
        this.contacts.delete(previous);
      }
    }
    this.contacts.delete(moved);

    for (const [other, otherBounds] of this.bounds) {
      if (other !== moved && overlaps(movedBounds, otherBounds) && intersects(moved, other)) {
        this.addContact(moved, other);
        this.addContact(other, moved);
      }
    }
    return new Set(this.contacts.keys());
  }

  private addContact(object: SceneObject, other: SceneObject): void {
    let contacts = this.contacts.get(object);
    if (!contacts) {
      contacts = new Set();
      this.contacts.set(object, contacts);
    }
    contacts.add(other);
  }
}

function overlaps(a: ObjectBounds, b: ObjectBounds): boolean {
  return (
    a.min.x <= b.max.x &&
    a.max.x >= b.min.x &&
    a.min.y <= b.max.y &&
    a.max.y >= b.min.y &&
    a.min.z <= b.max.z &&
    a.max.z >= b.min.z
  );
}

function intersects(first: SceneObject, second: SceneObject): boolean {
  return first.meshes.some((part) =>
    second.meshes.some(
      (otherPart) =>
        part.intersectsMesh(otherPart, true) &&
        obstructs(part, otherPart, second) &&
        obstructs(otherPart, part, first) &&
        (surfacesIntersect(part, otherPart) ?? true),
    ),
  );
}

function obstructs(base: AbstractMesh, supportPart: AbstractMesh, support: SceneObject): boolean {
  if (!support.support) {
    return true;
  }
  const body = base.getBoundingInfo().boundingBox;
  const surface = supportPart.getBoundingInfo().boundingBox;
  const bottom = body.minimumWorld.y;
  const top = surface.maximumWorld.y;
  // Only ignore near-horizontal contact at the top of this part, including
  // the small difference between the exported plank heights and furniture bases.
  if (Math.abs(bottom - top) <= SUPPORT_TOLERANCE) {
    return false;
  }
  if (support.support !== 'floor') {
    return true;
  }

  // The slab's bounding box can span a stair opening. Sample the shared
  // footprint before treating an overlap with that box as a collision.
  const minX = Math.max(body.minimumWorld.x, surface.minimumWorld.x);
  const maxX = Math.min(body.maximumWorld.x, surface.maximumWorld.x);
  const minZ = Math.max(body.minimumWorld.z, surface.minimumWorld.z);
  const maxZ = Math.min(body.maximumWorld.z, surface.maximumWorld.z);
  for (const x of [minX, (minX + maxX) / 2, maxX]) {
    for (const z of [minZ, (minZ + maxZ) / 2, maxZ]) {
      const height = surfaceHeightAt(supportPart, x, z, top);
      if (height !== undefined && height > bottom + SUPPORT_TOLERANCE) {
        return true;
      }
    }
  }
  return false;
}

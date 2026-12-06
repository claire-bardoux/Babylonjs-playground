import type { Ray } from '@babylonjs/core/Culling/ray';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import {
  getObjectBounds,
  SUPPORT_TOLERANCE,
  type ObjectBounds,
  type SceneObject,
} from './scene-object';
import { surfaceHeightAt } from './scene-surfaces';

interface PlacementSession {
  readonly object: SceneObject;
  readonly originalPosition: Vector3;
  readonly originalUnsupported: boolean;
  offsetX: number;
  offsetZ: number;
  planeY: number;
  manual: boolean;
  floor?: SceneObject;
  ray: Ray;
}

export interface PlacementState {
  readonly placing: boolean;
  readonly levels: ReadonlyArray<{ id: number; name: string }>;
  readonly levelId?: number;
}

const HEIGHT_STEP = 0.05;

export class ScenePlacement {
  private floors: SceneObject[] = [];
  private surfaces: SceneObject[] = [];
  private lastPlacement = new WeakMap<SceneObject, Pick<PlacementSession, 'floor' | 'manual'>>();
  private session?: PlacementSession;

  constructor(
    private readonly onMove: (object: SceneObject, unsupported: boolean) => void,
    private readonly onStateChange: (state: PlacementState) => void,
  ) {}

  get active(): boolean {
    return this.session !== undefined;
  }

  setObjects(objects: readonly SceneObject[]): void {
    this.session = undefined;
    this.lastPlacement = new WeakMap();
    this.floors = objects.filter((object) => object.support === 'floor');
    this.surfaces = objects.filter((object) => object.support === 'surface');
    this.publishState();
  }

  take(object: SceneObject, ray: Ray, originallyUnsupported: boolean): void {
    const bounds = getObjectBounds(object);
    const center = Vector3.Center(bounds.min, bounds.max);
    const previous = this.lastPlacement.get(object);
    const floor = previous?.floor ?? this.floorUnder(center.x, center.z, bounds.min.y);
    const point = pointAtHeight(ray, bounds.min.y) ?? center;
    this.session = {
      object,
      originalPosition: object.root.position.clone(),
      originalUnsupported: originallyUnsupported,
      offsetX: center.x - point.x,
      offsetZ: center.z - point.z,
      planeY: bounds.min.y,
      manual: previous?.manual ?? false,
      floor,
      ray,
    };
    this.publishState();
  }

  move(ray: Ray): void {
    const session = this.session;
    if (!session) {
      return;
    }
    session.ray = ray;

    const bounds = getObjectBounds(session.object);
    const center = Vector3.Center(bounds.min, bounds.max);
    let y = session.manual ? bounds.min.y : session.planeY;
    let point = pointAtHeight(ray, session.planeY);
    let unsupported = false;

    if (!session.manual) {
      const hovered = this.hoveredSurface(session, ray);
      const floor = session.floor;
      const surface = hovered?.object ?? floor;
      if (surface) {
        y = hovered?.y ?? getObjectBounds(surface).max.y;
        point = pointAtHeight(ray, y);
        if (point) {
          const x = point.x + session.offsetX;
          const z = point.z + session.offsetZ;
          const supportY = supportUnder(surface, x, z, y, 3 * SUPPORT_TOLERANCE);
          y = supportY ?? y;
          unsupported = supportY === undefined || !supportsFootprint(surface, bounds, x, z, y);
        }
      }
    }

    if (point) {
      this.translate(
        session.object,
        point.x + session.offsetX - center.x,
        y - bounds.min.y,
        point.z + session.offsetZ - center.z,
        unsupported,
      );
    }
  }

  adjustHeight(direction: number): void {
    const session = this.session;
    if (!session) {
      return;
    }
    if (!session.manual) {
      const bounds = getObjectBounds(session.object);
      const center = Vector3.Center(bounds.min, bounds.max);
      const point = pointAtHeight(session.ray, bounds.min.y) ?? center;
      session.planeY = bounds.min.y;
      session.offsetX = center.x - point.x;
      session.offsetZ = center.z - point.z;
      session.manual = true;
    }
    this.translate(session.object, 0, direction * HEIGHT_STEP, 0, false);
  }

  snapToSupport(): void {
    const session = this.session;
    if (session) {
      session.manual = false;
      this.move(session.ray);
    }
  }

  setLevel(id: number): void {
    const session = this.session;
    const floor = this.floors.find((object) => object.root.uniqueId === id);
    if (session && floor) {
      session.floor = floor;
      session.manual = false;
      this.move(session.ray);
      this.publishState();
    }
  }

  finish(): void {
    if (this.session) {
      const { object, floor, manual } = this.session;
      this.lastPlacement.set(object, { floor, manual });
    }
    this.endSession();
  }

  private endSession(): void {
    this.session = undefined;
    this.publishState();
  }

  cancel(): void {
    const session = this.session;
    if (session) {
      session.object.root.position.copyFrom(session.originalPosition);
      this.onMove(session.object, session.originalUnsupported);
      this.endSession();
    }
  }

  private hoveredSurface(
    session: PlacementSession,
    ray: Ray,
  ): { object: SceneObject; y: number } | undefined {
    if (ray.direction.y >= 0) {
      return undefined;
    }
    let nearest: { object: SceneObject; y: number; distance: number } | undefined;
    for (const object of this.surfaces) {
      if (object === session.object) {
        continue;
      }

      let candidate: typeof nearest;
      for (const mesh of object.meshes) {
        const hit = ray.intersectsMesh(mesh);
        if (
          hit.pickedPoint &&
          hit.distance < Math.min(candidate?.distance ?? Infinity, nearest?.distance ?? Infinity) &&
          Math.abs(hit.getNormal(true, false)?.y ?? 0) > 0.95 &&
          Math.abs(hit.pickedPoint.y - mesh.getBoundingInfo().boundingBox.maximumWorld.y) <=
            SUPPORT_TOLERANCE
        ) {
          candidate = { object, y: hit.pickedPoint.y, distance: hit.distance };
        }
      }

      if (candidate) {
        // Check the level only after a ray hits a possible support.
        const bounds = getObjectBounds(object);
        const center = Vector3.Center(bounds.min, bounds.max);
        const floor = this.floorUnder(center.x, center.z, bounds.min.y);
        if (!session.floor || !floor || floor === session.floor) {
          nearest = candidate;
        }
      }
    }
    return nearest;
  }

  private floorUnder(x: number, z: number, y: number): SceneObject | undefined {
    let floor: SceneObject | undefined;
    let height = -Infinity;
    for (const candidate of this.floors) {
      const support = supportUnder(candidate, x, z, y);
      if (support !== undefined && support > height) {
        floor = candidate;
        height = support;
      }
    }
    return floor;
  }

  private translate(
    object: SceneObject,
    x: number,
    y: number,
    z: number,
    unsupported: boolean,
  ): void {
    const position = object.root.getAbsolutePosition().add(new Vector3(x, y, z));
    object.root.setAbsolutePosition(position);
    this.onMove(object, unsupported);
  }

  private publishState(): void {
    this.onStateChange({
      placing: this.active,
      levels: this.floors.map((floor) => ({ id: floor.root.uniqueId, name: floor.root.name })),
      levelId: this.session?.floor?.root.uniqueId,
    });
  }
}

function pointAtHeight(ray: Ray, y: number): Vector3 | undefined {
  if (Math.abs(ray.direction.y) < 0.0001) {
    return undefined;
  }
  const distance = (y - ray.origin.y) / ray.direction.y;
  return distance >= 0 ? ray.origin.add(ray.direction.scale(distance)) : undefined;
}

function supportUnder(
  object: SceneObject,
  x: number,
  z: number,
  maxHeight: number,
  maxDrop = Infinity,
): number | undefined {
  let highest: number | undefined;
  for (const mesh of object.meshes) {
    const height = surfaceHeightAt(mesh, x, z, maxHeight);
    if (height !== undefined && maxHeight - height <= maxDrop) {
      highest = Math.max(highest ?? -Infinity, height);
    }
  }
  return highest;
}

function supportsFootprint(
  surface: SceneObject,
  bounds: ObjectBounds,
  x: number,
  z: number,
  y: number,
): boolean {
  const offsetX = (bounds.max.x - bounds.min.x) * 0.35;
  const offsetZ = (bounds.max.z - bounds.min.z) * 0.35;
  for (const dx of [-offsetX, offsetX]) {
    for (const dz of [-offsetZ, offsetZ]) {
      const height = supportUnder(surface, x + dx, z + dz, y, SUPPORT_TOLERANCE);
      if (height === undefined || Math.abs(height - y) > SUPPORT_TOLERANCE) {
        return false;
      }
    }
  }
  return true;
}

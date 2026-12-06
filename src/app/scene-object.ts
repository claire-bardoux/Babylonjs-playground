import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

export interface SceneObject {
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly movable: boolean;
  readonly support?: 'floor' | 'surface';
}

export interface ObjectBounds {
  readonly min: Vector3;
  readonly max: Vector3;
}

export const SUPPORT_TOLERANCE = 0.008;

export function getObjectBounds(object: SceneObject): ObjectBounds {
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  object.root.computeWorldMatrix(true);
  for (const mesh of object.meshes) {
    mesh.computeWorldMatrix(true);
    const box = mesh.getBoundingInfo().boundingBox;
    min.minimizeInPlace(box.minimumWorld);
    max.maximizeInPlace(box.maximumWorld);
  }
  return { min, max };
}

export function createSceneObject(
  root: TransformNode,
  meshes: AbstractMesh[],
  canMove: boolean,
): SceneObject {
  const metadata: { gltf?: { extras?: { fixe?: unknown; appui?: unknown } } } | undefined =
    root.metadata;
  const extras = metadata?.gltf?.extras;
  const name = root.name;
  // The bundled models predate the optional appui tag.
  const floor =
    extras?.appui === 'plancher' ||
    /^(Plancher ·|Rez-de-chaussée · plancher|Étage · plancher|Terrain(?: et pelouse)?$|Terrasse en pierre$)/i.test(
      name,
    );
  const surface =
    extras?.appui === 'surface' ||
    /^(Table(?: basse| de | d[’'])|Petite table|Bureau en bois|Bibliothèque en noyer|Étagère\b|Chevet \d|Plan de travail)/i.test(
      name,
    );
  return {
    root,
    meshes,
    movable: canMove && !floor && extras?.fixe !== true,
    support: floor ? 'floor' : surface ? 'surface' : undefined,
  };
}

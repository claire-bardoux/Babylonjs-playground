import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { Engine } from '@babylonjs/core/Engines/engine';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Node } from '@babylonjs/core/node';
import { Scene } from '@babylonjs/core/scene';
import '@babylonjs/core/Rendering/edgesRenderer';
// Register WebGL shaders before the demo, selection layers, or GLB loader create effects.
import '@babylonjs/core/Shaders/default.vertex';
import '@babylonjs/core/Shaders/default.fragment';
import '@babylonjs/core/Shaders/line.vertex';
import '@babylonjs/core/Shaders/line.fragment';
import '@babylonjs/core/Shaders/color.vertex';
import '@babylonjs/core/Shaders/color.fragment';
import '@babylonjs/core/Shaders/boundingBoxRenderer.vertex';
import '@babylonjs/core/Shaders/boundingBoxRenderer.fragment';
import '@babylonjs/core/Shaders/depth.vertex';
import '@babylonjs/core/Shaders/depth.fragment';
import '@babylonjs/core/Shaders/glowMapMerge.vertex';
import '@babylonjs/core/Shaders/selection.vertex';
import '@babylonjs/core/Shaders/selection.fragment';
import '@babylonjs/core/Shaders/selectionOutline.fragment';
import '@babylonjs/core/Shaders/postprocess.vertex';
import '@babylonjs/core/Shaders/rgbdDecode.fragment';
import { surfaceHeightAt } from './scene-surfaces';
import { SceneSelection } from './scene-selection';
import { SceneCollisions } from './scene-collisions';
import type { SceneObject } from './scene-object';
import { ScenePlacement, type PlacementState } from './scene-placement';

const GLB_RANGE_THRESHOLD = 128 * 1024 * 1024;

export type PlacementFeedback = 'clear' | 'collision' | 'unsupported' | 'collision-unsupported';

/** Owns the Babylon resources for a single canvas. */
export class SceneViewer {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private readonly demoMeshes: Mesh[];
  private readonly selection: SceneSelection;
  private readonly collisions = new SceneCollisions();
  private readonly placement: ScenePlacement;
  private readonly pointerObserver;
  private readonly wheelObserver;
  private readonly resizeObserver: ResizeObserver;
  private moveEnabled = false;
  private importedScene?: { assets: AssetContainer; sourceUrl?: string };
  private pendingSourceUrl?: string;

  constructor(
    canvas: HTMLCanvasElement,
    onPlacementState: (state: PlacementState) => void,
    private readonly onPlacementFeedback: (feedback: PlacementFeedback) => void,
  ) {
    this.engine = new Engine(canvas, true, undefined, true);
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.06, 0.09, 0.15, 1);

    this.camera = new ArcRotateCamera(
      'camera',
      -Math.PI / 3,
      Math.PI / 3,
      6.5,
      Vector3.Zero(),
      this.scene,
    );
    this.camera.lowerRadiusLimit = 2.5;
    this.camera.upperRadiusLimit = 20;
    this.camera.zoomOnFactor = 1.15;
    console.log('attaching control');
    this.camera.attachControl(canvas, false);

    const light = new HemisphericLight('light', new Vector3(1, 2, -1), this.scene);
    light.intensity = 0.9;

    const cube = CreateBox('Cube turquoise', { size: 1.4 }, this.scene);
    const material = new StandardMaterial('cube-material', this.scene);
    material.diffuseColor = Color3.FromHexString('#52DCC3');
    cube.material = material;
    cube.position.x = -1.15;
    const otherCube = CreateBox('Cube bleu', { size: 1.4 }, this.scene);
    const otherMaterial = new StandardMaterial('other-cube-material', this.scene);
    otherMaterial.diffuseColor = Color3.FromHexString('#7199F4');
    otherCube.material = otherMaterial;
    otherCube.position.x = 1.15;
    this.demoMeshes = [cube, otherCube];
    for (const mesh of this.demoMeshes) {
      mesh.enableEdgesRendering();
      mesh.edgesColor = new Color4(0, 0, 0, 1);
      mesh.edgesWidth = 2;
    }

    try {
      this.selection = new SceneSelection(this.scene);
      let placing = false;
      this.placement = new ScenePlacement(
        (object, unsupported) => this.updatePlacementFeedback(object, unsupported),
        (state) => {
          if (placing !== state.placing) {
            this.selection.setPlacing(state.placing);
            const pointers = this.camera.inputs.attached['pointers'];
            if (state.placing) {
              console.log('detaching control');
              pointers?.detachControl();
            } else {
              console.log('attaching control to false? ');
              pointers?.attachControl(false);
            }
            placing = state.placing;
          }
          onPlacementState(state);
        },
      );
      this.setObjects(this.demoMeshes);
    } catch (error) {
      this.scene.dispose();
      this.engine.dispose();
      throw error;
    }

    const pickRay = () =>
      this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, null, this.camera);
    this.pointerObserver = this.scene.onPointerObservable.add(
      ({ type, event, pickInfo }) => {
        const touch = 'pointerType' in event && event.pointerType === 'touch';
        if (touch && 'isPrimary' in event && event.isPrimary === false) {
          return;
        }
        if (type === PointerEventTypes.POINTERMOVE) {
          if (this.placement.active && (event.buttons === 0 || touch)) {
            this.placement.move(pickRay());
          }
          return;
        }

        if (event.button !== 0) {
          return;
        }
        if (this.placement.active) {
          this.placement.move(pickRay());
          this.placement.finish();
          return;
        }
        const object = this.selection.fromMesh(pickInfo?.pickedMesh);
        this.selection.select(object);
        if (this.moveEnabled && object?.movable) {
          const unsupported = this.collisions.isUnsupported(object);
          this.updatePlacementFeedback(object, unsupported);
          this.placement.take(object, pickRay(), unsupported);
        } else {
          this.publishPlacementFeedback(object);
        }
      },
      PointerEventTypes.POINTERMOVE |
        PointerEventTypes.POINTERTAP |
        PointerEventTypes.POINTERDOUBLETAP,
    );

    this.wheelObserver = this.scene.onPrePointerObservable.add((pointer) => {
      const event = pointer.event as WheelEvent;
      if (this.placement.active && event.shiftKey) {
        pointer.skipOnPointerObservable = true;
        event.preventDefault();
        const delta = event.deltaY || event.deltaX;
        this.placement.adjustHeight(-Math.sign(delta));
      }
    }, PointerEventTypes.POINTERWHEEL);

    this.resizeObserver = new ResizeObserver(() => this.engine.resize());
    this.resizeObserver.observe(canvas);
    this.engine.runRenderLoop(() => this.scene.render());
  }

  setMoveEnabled(enabled: boolean): void {
    this.moveEnabled = enabled;
    if (!enabled) {
      this.placement.cancel();
    }
  }

  adjustHeight(direction: number): void {
    this.placement.adjustHeight(direction);
  }

  snapToSupport(): void {
    this.placement.snapToSupport();
  }

  setPlacementLevel(id: number): void {
    this.placement.setLevel(id);
  }

  cancelPlacement(): void {
    this.placement.cancel();
  }

  async importGlb(file: File): Promise<boolean> {
    const [{ LoadAssetContainerAsync }] = await Promise.all([
      import('@babylonjs/core/Loading/sceneLoader'),
      import('@babylonjs/loaders/glTF/2.0'),
    ]);
    if (this.scene.isDisposed) {
      return false;
    }

    // Let Babylon request only the required byte ranges of very large local files.
    const sourceUrl = file.size >= GLB_RANGE_THRESHOLD ? URL.createObjectURL(file) : undefined;
    this.pendingSourceUrl = sourceUrl;
    let assets: AssetContainer | undefined;
    try {
      const source = sourceUrl ?? new Uint8Array(await file.arrayBuffer());
      if (this.scene.isDisposed) {
        return false;
      }

      const skinnedNodes = new Set<Node>();
      assets = await LoadAssetContainerAsync(source, this.scene, {
        pluginExtension: '.glb',
        name: file.name,
        pluginOptions: {
          gltf: {
            useRangeRequests: sourceUrl !== undefined,
            // Babylon can reparent a single skinned mesh next to unrelated meshes.
            onSkinLoaded: (_, skinnedNode) => skinnedNodes.add(skinnedNode),
          },
        },
      });
      if (this.scene.isDisposed) {
        return false;
      }

      const meshes = assets.meshes.filter(
        (mesh) => mesh.getTotalVertices() > 0 && mesh.isEnabled() && mesh.isVisible,
      );
      if (meshes.length === 0) {
        return false;
      }

      // Keep the previous scene visible until the incoming model is ready.
      assets.addAllToScene();
      this.frameMeshes(meshes);
      this.setObjects(meshes, skinnedNodes);
      const demoFloor = meshes.find((mesh) => mesh.name === 'Plancher · Démo rayons');
      if (demoFloor) {
        const { minimumWorld, maximumWorld } = demoFloor.getBoundingInfo().boundingBox;
        const centerX = (minimumWorld.x + maximumWorld.x) / 2;
        const centerZ = (minimumWorld.z + maximumWorld.z) / 2;
        const startHeight = maximumWorld.y + 1.5;
        surfaceHeightAt(demoFloor, minimumWorld.x - 0.5, centerZ, startHeight, true);
        surfaceHeightAt(demoFloor, centerX, centerZ, startHeight, true);
        surfaceHeightAt(
          demoFloor,
          (centerX + maximumWorld.x) / 2 + 0.25,
          centerZ,
          startHeight,
          true,
        );
      }
      this.disposeImportedScene();
      this.importedScene = { assets, sourceUrl };
      for (const mesh of this.demoMeshes) {
        mesh.setEnabled(false);
      }
      return true;
    } finally {
      this.pendingSourceUrl = undefined;
      if (!assets || this.importedScene?.assets !== assets) {
        assets?.dispose();
        if (sourceUrl) {
          URL.revokeObjectURL(sourceUrl);
        }
      }
    }
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.engine.stopRenderLoop();
    this.scene.onPointerObservable.remove(this.pointerObserver);
    this.scene.onPrePointerObservable.remove(this.wheelObserver);
    this.collisions.setObjects([]);
    this.placement.setObjects([]);
    this.selection.dispose();
    this.disposeImportedScene();
    this.scene.dispose();
    if (this.pendingSourceUrl) {
      URL.revokeObjectURL(this.pendingSourceUrl);
      this.pendingSourceUrl = undefined;
    }
    this.engine.dispose();
  }

  private updatePlacementFeedback(object: SceneObject, unsupported: boolean): void {
    this.selection.setCollisions(this.collisions.update(object, unsupported));
    this.publishPlacementFeedback(object);
  }

  private publishPlacementFeedback(object?: SceneObject): void {
    if (!object) {
      this.onPlacementFeedback('clear');
      return;
    }

    const unsupported = this.collisions.isUnsupported(object);
    if (this.collisions.isColliding(object)) {
      this.onPlacementFeedback(unsupported ? 'collision-unsupported' : 'collision');
    } else {
      this.onPlacementFeedback(unsupported ? 'unsupported' : 'clear');
    }
  }

  private setObjects(meshes: AssetContainer['meshes'], skinnedNodes?: ReadonlySet<Node>): void {
    const objects = this.selection.setMeshes(meshes, skinnedNodes);
    this.collisions.setObjects(objects);
    this.placement.setObjects(objects);
    this.publishPlacementFeedback();
  }

  private disposeImportedScene(): void {
    if (this.importedScene) {
      const { assets, sourceUrl } = this.importedScene;
      assets.removeAllFromScene();
      assets.dispose();
      if (sourceUrl) {
        URL.revokeObjectURL(sourceUrl);
      }
      this.importedScene = undefined;
    }
  }

  private frameMeshes(meshes: AssetContainer['meshes']): void {
    for (const mesh of meshes) {
      mesh.computeWorldMatrix(true);
    }

    this.camera.inertialAlphaOffset = 0;
    this.camera.inertialBetaOffset = 0;
    this.camera.inertialRadiusOffset = 0;
    this.camera.inertialPanningX = 0;
    this.camera.inertialPanningY = 0;
    this.camera.lowerRadiusLimit = null;
    this.camera.upperRadiusLimit = null;
    this.camera.zoomOn(meshes, true);

    const radius = Math.max(this.camera.radius, 0.001);
    this.camera.radius = radius;
    this.camera.lowerRadiusLimit = radius * 0.02;
    this.camera.upperRadiusLimit = radius * 10;
    this.camera.wheelDeltaPercentage = 0.01;
    this.camera.pinchDeltaPercentage = 0.01;
    this.camera.minZ = radius * 0.001;
    this.camera.maxZ = radius * 20;
  }
}

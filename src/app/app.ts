import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Engine } from '@babylonjs/core/Engines/engine';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Scene } from '@babylonjs/core/scene';

@Component({
  selector: 'app-root',
  template: `
    <main>
      <h1>Babylon.js Playground</h1>
      <p id="controls">
        Fais glisser la scène pour tourner. Utilise la molette ou pince l’écran pour zoomer.
      </p>
      <canvas
        #canvas
        tabindex="0"
        aria-label="Scène 3D avec un cube animé"
        aria-describedby="controls"
      >
        Ton navigateur ne prend pas en charge le canvas.
      </canvas>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    </main>
  `,
})
export class App {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly destroyRef = inject(DestroyRef);
  protected readonly error = signal('');

  constructor() {
    afterNextRender(() => this.createScene(this.canvas().nativeElement));
  }

  private createScene(canvas: HTMLCanvasElement): void {
    let engine: Engine;

    try {
      engine = new Engine(canvas, true, undefined, true);
    } catch (error) {
      this.error.set('Impossible d’afficher la scène 3D. Vérifie que WebGL est disponible.');
      console.error(error);
      return;
    }

    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.06, 0.09, 0.15, 1);

    const camera = new ArcRotateCamera(
      'camera',
      -Math.PI / 3,
      Math.PI / 3,
      5,
      Vector3.Zero(),
      scene,
    );
    camera.lowerRadiusLimit = 2.5;
    camera.upperRadiusLimit = 20;
    camera.attachControl(canvas, true);

    const light = new HemisphericLight('light', new Vector3(1, 2, -1), scene);
    light.intensity = 0.9;

    const cube = CreateBox('cube', { size: 1.65 }, scene);
    const material = new StandardMaterial('cube-material', scene);
    material.diffuseColor = Color3.FromHexString('#52DCC3');
    cube.material = material;
    cube.rotation.x = 0.3;

     const resizeObserver = new ResizeObserver(() => engine.resize());
    resizeObserver.observe(canvas);
    this.destroyRef.onDestroy(() => {
      resizeObserver.disconnect();
      engine.stopRenderLoop();
      scene.dispose();
      engine.dispose();
    });


    engine.runRenderLoop(() => {
      cube.rotation.y += engine.getDeltaTime() * 0.00000001;
      scene.render();
    });
  }
}

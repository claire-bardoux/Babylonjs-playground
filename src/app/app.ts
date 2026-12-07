import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { SceneViewer, type PlacementFeedback } from './scene-viewer';
import type { PlacementState } from './scene-placement';

const placementMessages = {
  clear: { icon: '✓', text: 'Aucune collision' },
  collision: { icon: '✕', text: 'Collision avec un objet' },
  unsupported: { icon: '⚠︎', text: 'Appui insuffisant sous l’objet' },
  'collision-unsupported': { icon: '✕', text: 'Collision et appui insuffisant sous l’objet' },
} satisfies Record<PlacementFeedback, { icon: string; text: string }>;

@Component({
  selector: 'app-root',
  template: `
    <main (keydown.escape)="cancelPlacement()">
      <h1>Babylon.js Playground</h1>
      <p id="controls">
        Clique ou touche un objet pour le sélectionner. Clique ou touche le fond pour le
        désélectionner. Fais glisser avec le clic gauche ou au toucher pour tourner, et avec le clic
        droit pour déplacer la vue. Utilise la molette ou pince l’écran pour zoomer.
      </p>
      <div class="scene-import">
        <label for="scene-file">Importer une scène (.glb)</label>
        <input
          #sceneFile
          id="scene-file"
          type="file"
          accept=".glb"
          [disabled]="!sceneReady() || loading()"
          (change)="importScene(sceneFile)"
        />
        <p class="import-status" role="status">
          @if (loading()) {
            Chargement de la scène…
          } @else if (sceneName()) {
            Scène affichée : {{ sceneName() }}
          }
        </p>
      </div>
      <div class="scene-tools">
        <button
          type="button"
          [disabled]="!sceneReady()"
          [attr.aria-pressed]="moveEnabled()"
          (click)="toggleMove()"
        >
          Déplacer
        </button>
        @if (moveEnabled()) {
          <button type="button" [disabled]="!placement().placing" (click)="adjustHeight(1)">
            Monter
          </button>
          <button type="button" [disabled]="!placement().placing" (click)="adjustHeight(-1)">
            Descendre
          </button>
          <button type="button" [disabled]="!placement().placing" (click)="snapToSupport()">
            Recaler sur un appui
          </button>
          @if (placement().placing && placement().levels.length > 1) {
            <label>
              Niveau
              <select #level (change)="setPlacementLevel(level.value)">
                <option value="" [selected]="placement().levelId === undefined" disabled>
                  Choisir
                </option>
                @for (item of placement().levels; track item.id) {
                  <option [value]="item.id" [selected]="placement().levelId === item.id">
                    {{ item.name }}
                  </option>
                }
              </select>
            </label>
          }
        }
      </div>
      @if (moveEnabled()) {
        <p id="move-controls">
          Clique ou touche pour prendre, puis pour poser. Le clic droit permet de déplacer la vue
          pendant le placement. Maj + molette règle la hauteur. Échap ramène l’objet à son point de
          départ.
        </p>
      }
      <div class="scene-viewport">
        <canvas
          #canvas
          tabindex="0"
          aria-label="Scène 3D"
          [attr.aria-describedby]="moveEnabled() ? 'controls move-controls' : 'controls'"
        >
          Ton navigateur ne prend pas en charge le canvas.
        </canvas>
        <div role="status" aria-atomic="true">
          @let feedback = placementFeedback();
          @if (placement().placing || feedback !== 'clear') {
            <div class="placement-status" [attr.data-feedback]="feedback">
              <span class="placement-status-icon" aria-hidden="true">
                {{ placementMessages[feedback].icon }}
              </span>
              <span>{{ placementMessages[feedback].text }}</span>
            </div>
          }
        </div>
      </div>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    </main>
  `,
})
export class App {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly destroyRef = inject(DestroyRef);
  private viewer?: SceneViewer;
  protected readonly error = signal('');
  protected readonly sceneReady = signal(false);
  protected readonly loading = signal(false);
  protected readonly sceneName = signal('');
  protected readonly moveEnabled = signal(false);
  protected readonly placement = signal<PlacementState>({ placing: false, levels: [] });
  protected readonly placementFeedback = signal<PlacementFeedback>('clear');
  protected readonly placementMessages = placementMessages;

  constructor() {
    afterNextRender(() => {
      try {
        this.viewer = new SceneViewer(
          this.canvas().nativeElement,
          (state) => {
            if (!this.destroyRef.destroyed) {
              this.placement.set(state);
            }
          },
          (feedback) => this.placementFeedback.set(feedback),
        );
        this.destroyRef.onDestroy(() => this.viewer?.dispose());
        this.sceneReady.set(true);
      } catch (error) {
        this.error.set('Impossible d’afficher la scène 3D. Vérifie que WebGL est disponible.');
        console.error(error);
      }
    });
  }

  protected toggleMove(): void {
    const enabled = !this.moveEnabled();
    this.moveEnabled.set(enabled);
    this.viewer?.setMoveEnabled(enabled);
  }

  protected adjustHeight(direction: number): void {
    this.viewer?.adjustHeight(direction);
  }

  protected snapToSupport(): void {
    this.viewer?.snapToSupport();
  }

  protected setPlacementLevel(id: string): void {
    this.viewer?.setPlacementLevel(Number(id));
  }

  protected cancelPlacement(): void {
    this.viewer?.cancelPlacement();
  }

  protected async importScene(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';

    if (!file || !this.viewer || this.loading()) {
      return;
    }

    if (!file.name.toLowerCase().endsWith('.glb')) {
      this.error.set('Choisis un fichier au format .glb.');
      return;
    }

    this.error.set('');
    this.loading.set(true);

    try {
      const imported = await this.viewer.importGlb(file);
      if (this.destroyRef.destroyed) {
        return;
      }

      if (imported) {
        this.sceneName.set(file.name);
      } else {
        this.error.set('Ce fichier ne contient aucun maillage à afficher.');
      }
    } catch (error) {
      if (!this.destroyRef.destroyed) {
        this.error.set('Impossible d’importer ce fichier .glb.');
        console.error(error);
      }
    } finally {
      if (!this.destroyRef.destroyed) {
        this.loading.set(false);
      }
    }
  }
}

# Babylon.js Playground

Une application Angular avec une scène Babylon.js. Au démarrage, la scène affiche deux cubes.
Fais glisser la scène pour orienter la caméra et utilise la molette ou un geste de pincement pour zoomer.

## Démarrer en local

```sh
npm ci
npm start
```

Ouvre [http://localhost:4200](http://localhost:4200).

## Importer un décor

Choisis un fichier local avec **Importer une scène (.glb)**. La caméra cadre automatiquement le
modèle. Chaque import réussi remplace le décor affiché. Si le fichier est illisible ou vide, le
décor précédent reste visible.

Le fichier de test `maison-jardin-interieur-2go.glb` présente la maison en coupe, avec un
rez-de-chaussée et un étage meublés. Son conteneur mesure 2 Gio. Environ 37 Mo correspondent à la
maquette et le reste est un bloc de remplissage pour tester les gros fichiers. Le visualiseur lit
les données utiles par plages d’octets.

Après un clonage, extrais le fichier depuis son archive à la racine du dépôt pour l’importer dans
le visualiseur.

```bash
gzip -dc work/fixtures/maison-jardin-interieur-2go.glb.gz > public/maison-jardin-interieur-2go.glb
```

## Modifier la scène

Le [composant Angular](src/app/app.ts) gère le sélecteur de fichier et les messages.
Le [visualiseur Babylon.js](src/app/scene-viewer.ts) gère le rendu, l’import et la caméra.
Utilise `npm run build` pour compiler l’application en mode production.

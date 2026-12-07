# OpenCade Tarot

Tarot français, en solo contre l'ordinateur, entièrement hors ligne. Toutes les décisions des adversaires sont
calculées sur l'appareil : aucun compte, aucun serveur, aucune télémétrie.

## Lancer et jouer

Avec Node 22.12 ou ultérieur, lancez `npm ci` puis `npm run dev`. Ouvrez l’adresse indiquée
par Vite. Choisissez le nombre de joueurs, puis la durée de la partie.

| Joueurs | Nombre de donnes | Par défaut |
| --- | --- | --- |
| 3 | 3, 6, 9 ou 15 | 3 |
| 4 | 1, 4, 8 ou 16 | 4 |
| 5 | 5, 10 ou 15 | 5 |

« Durée libre » est disponible pour chaque variante et reste sélectionnée si vous changez
le nombre de joueurs. Lancez une nouvelle partie. Vous êtes en bas de la table.
Touchez une carte pour la sélectionner, puis touchez-la à nouveau ou appuyez
sur « Jouer ». Au clavier, utilisez Tab ou les flèches pour naviguer dans la main et Entrée
pour sélectionner et jouer.

La partie se sauvegarde dans le navigateur à chaque action. « Reprendre la partie » retrouve la
position et, pendant l’écart, les cartes déjà sélectionnées. Avec IndexedDB indisponible,
la partie reste en mémoire pendant la session. Le mode hors ligne fonctionne après le
premier chargement de la version de production.

## Construire et tester

`npm run build` construit le simulateur dans `dist/` et le site installable dans `dist/web/`.
`npm run preview` sert ce dernier. `npm run check:precache` et `npm run check:licenses`
vérifient le précache et les licences. Pour des tests ciblés :

```sh
npx vitest run tests/ui/controller.test.ts
npm run build
npx playwright test tests/e2e/partie.spec.ts --project=chromium-mobile
```

L’adresse accepte `?seed=texte` pour reproduire la distribution et
`?seed=texte&ia=choix` pour fixer aussi la graine des mémoires IA,
indépendamment de celle des cartes. Sans `ia`, chaque nouvelle partie tire
un sel aléatoire conservé dans la sauvegarde avec les mémoires en cours.
`?vitesse=instantanee` supprime les pauses. `?exemple=encheres`,
`?exemple=milieu` et `?exemple=score` ouvrent des positions prédéfinies.

Code MIT (`LICENSE`). Éléments graphiques CC BY 4.0 (`LICENSE-ASSETS.md`).

## Simulateur

Avec Node 22.12 ou ultérieur, installer les dépendances de développement puis compiler et lancer le simulateur.

```sh
npm ci
npm run build
npm run simulate -- --players 4 --rounds 50 --seed tarot --ai random --output results.json
```

Sans `--output`, le rapport JSON est écrit sur la sortie standard. Le simulateur joue
des parties d'une donne avec des graines dérivées et enchaîne les sièges donneurs. Les
redistributions des donnes annulées conservent le PRNG de leur partie. Le rapport compte
les donnes scorées et les annulations, mesure le temps passé dans le moteur par décision (vue et validations) et signale les
violations par un code de sortie non nul.

Pour comparer les IA sur les mêmes distributions en faisant tourner les sièges, lancer le tournoi.

```sh
npm run simulate -- --tournament --players 4 --rounds 50 --seed tarot --ai amateur,random,random,random --rotate-seats --output results.json
```

Les niveaux et les statistiques du tournoi sont détaillés dans [IA et tournoi](docs/ia.md).
Les règles et les conventions de score sont décrites dans [Règles et choix](docs/regles-choix.md).

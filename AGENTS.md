# Travailler sur OpenCade Tarot

## Contraintes

- Garde de marque sur les fichiers suivis et les messages de commit. Aucun identifiant de ticket,
  nom de machine, IP, domaine privé, forge ou détail d'infrastructure privée.
- Le moteur et l'IA sont purs. Toute source d'aléa est un PRNG à état explicite.
  Les fonctions publiques ne modifient pas leurs arguments. Un rejet laisse l'état intact.
- Les cartes et les scores se calculent en demi-points entiers. Les règles et décisions sont dans
  `docs/regles-choix.md`.
- React et React DOM sont les seules dépendances d’exécution. Aucun son, réseau de jeu ni télémétrie.
  Code MIT et éléments CC BY 4.0.

## Organisation

- `src/engine` contient les règles, le journal et le rejeu.
- `src/ai` choisit une action depuis la projection du joueur.
- `src/ui` contient les écrans, la table, les cartes et le contrôleur.
- `src/persistence` gère les sauvegardes. `src/pwa` porte les types de la PWA.
- `simulator` vérifie les invariants et produit un rapport JSON.

## Tests et commits

Écrire les tests avec le code couvert. Pendant le développement, lancer les fichiers concernés
avec `DEALS_RUNS=50 npx vitest run tests/<fichier>.test.ts`. Une seule passe complète finale
`npm run lint && npm run typecheck && DEALS_RUNS=50 TOURNAMENT_RUNS=50 npm test && npm run build && npm run check:precache && npm run check:licenses`.

Ajouter les chemins explicitement. Auteur David Sevin, titre français, dernière ligne
`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Laisser la publication au relecteur.

## CI

Les références aux images de la CI sont écrites en clair dans les fichiers de `.woodpecker/`.
La CI installe les versions verrouillées, lance le lint typé, le contrôle des types, les tests
avec 1000 donnes et le build, puis génère le SBOM et contrôle les dépendances et les secrets.
La CI sélectionne les E2E par impact depuis la base de comparaison et refuse toute sélection couvrant la suite complète.
Le niveau N0 ne lance aucun navigateur, le niveau N1 utilise les quatre projets et le niveau N3 lance la spec partie sur chromium-mobile.

# Attestation : 100 000 donnes simulées par variante

La spécification (§ 11) demande de simuler au moins 100 000 donnes par variante, sans carte perdue ou dupliquée, sans action illégale acceptée, sans blocage, avec 91 points de cartes, une somme des scores nulle et des parties reproductibles.

## Commande

Commit `618346a`, image `node:26`, une campagne par variante. `--rounds 100000` distribue 100 000 donnes par rotation des sièges :

```sh
npm ci && npm run build
node dist/simulator/simulate.js --players 3 --rounds 100000 --seed tarot-v04-100k --ai amateur,debutant,debutant --rotate-seats --output tarot-v04-100k-3j.json
node dist/simulator/simulate.js --players 4 --rounds 100000 --seed tarot-v04-100k --ai amateur,debutant,debutant,debutant --rotate-seats --output tarot-v04-100k-4j.json
node dist/simulator/simulate.js --players 5 --rounds 100000 --seed tarot-v04-100k --ai amateur,debutant,debutant,debutant,debutant --rotate-seats --output tarot-v04-100k-5j.json
```

## Résultat

Ordre des violations : cartes perdues · doublons · action illégale acceptée · blocage · total ≠ 91 points · somme des scores non nulle · rejeu différent.

| Joueurs | Donnes distribuées | Donnes jouées | Annulées (tous passent / Petit sec) | Violations | Moteur médian / max | Durée |
|---|---|---|---|---|---|---|
| 3 | 100 000 × 3 = 300 000 | 258 890 | 41 110 / 36 | 0 · 0 · 0 · 0 · 0 · 0 · 0 | 8 µs / 5.0 ms | 24 min |
| 4 | 100 000 × 4 = 400 000 | 337 291 | 62 709 / 752 | 0 · 0 · 0 · 0 · 0 · 0 · 0 | 7 µs / 10.7 ms | 29 min |
| 5 | 100 000 × 5 = 500 000 | 497 044 | 2 956 / 3 335 | 0 · 0 · 0 · 0 · 0 · 0 · 0 | 9 µs / 8.2 ms | 43 min |

Chaque donne est rejouée depuis son état initial et son journal : 0 écart.

Le temps maximal du moteur dépasse une fois l'objectif de 10 ms (10,7 ms à 4 joueurs, sur plus de 10 millions d'appels, machine partagée) ; la médiane est de quelques microsecondes. Les rapports complets sont dans `docs/simulations/`.

## Rejeu au commit `3eb2f34` (V0.4 finale)

Les mêmes commandes, rejouées le 5 décembre 2026 au commit `3eb2f34` sur une machine partagée, en trois processus parallèles, donnent exactement les mêmes nombres de donnes jouées et annulées, et toujours zéro violation :

| Joueurs | Donnes jouées | Annulées (tous passent / Petit sec) | Violations | Moteur médian / max | Durée |
|---|---|---|---|---|---|
| 3 | 258 890 | 41 110 / 36 | 0 · 0 · 0 · 0 · 0 · 0 · 0 | 4 µs / 1.9 ms | 9 min |
| 4 | 337 291 | 62 709 / 752 | 0 · 0 · 0 · 0 · 0 · 0 · 0 | 4 µs / 2.7 ms | 11 min |
| 5 | 497 044 | 2 956 / 3 335 | 0 · 0 · 0 · 0 · 0 · 0 · 0 | 4 µs / 5.7 ms | 16 min |

Le simulateur et l'interface jouent les mêmes règles. Le temps maximal du moteur reste sous l'objectif de 10 ms. Rapports : `docs/simulations/tarot-v04-100k-<j>j-3eb2f34.json`.

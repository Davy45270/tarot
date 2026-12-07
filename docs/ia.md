# IA et tournoi de tarot

## Niveaux

- **Amateur.** La note d'enchère valorise les bouts, le nombre et la hauteur des atouts,
  les rois, les dames et les couleurs courtes. Le Petit est pénalisé s'il est mal protégé.
  La note est multipliée par 18 et divisée par la taille de la main distribuée.
  L'IA choisit la plus haute enchère légale que sa main justifie, ou passe.
- **Débutant.** Avant chaque enchère, l'IA ajoute à la note de sa main un entier uniforme
  entre −6 et +6 tiré de son propre PRNG, puis applique les seuils de l'amateur. À l'écart
  et au jeu de la carte, le PRNG donne 30 % de chances de choisir une action légale
  uniforme à la place du choix heuristique. L'IA déclare ses poignées et décline le chelem comme l'amateur.
- **Confirmé.** Il reprend les enchères et l’écart de l’amateur. Sa politique
  heuristique évite les entames exposées aux coupes connues, chasse ou protège le
  Petit et charge les plis sûrs des alliés. Il compare les cartes légales par une
  recherche Monte-Carlo à horizon court.
- **Expert.** Il utilise les enchères publiques pour privilégier les distributions
  plausibles et compare les scores des déroulés complets. Il recherche aussi des
  variantes de l’écart heuristique.
- **Maître.** Il reprend les enchères et l’écart d’Expert. Au jeu de la carte,
  il explore les suites possibles par ISMCTS ou résout les fins de donne par camps.
- **Aléatoire (`random`).** La politique historique tire uniformément parmi les actions
  légales, y compris les enchères et les annonces.

| Joueurs | Cartes par main | Petite | Garde | Garde sans | Garde contre |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 3 | 24 | 32 | 39 | 55 | 68 |
| 4 | 18 | 34 | 41 | 57 | 70 |
| 5 | 15 | 28 | 35 | 51 | 64 |
À l'écart, l'heuristique privilégie les coupes, les cartes à points non protégées et la
conservation des atouts. Les niveaux heuristiques déclarent la plus grande poignée
disponible. Au jeu de la carte, ils tiennent compte de la valeur du pli, du camp qui le
tient, des cartes maîtresses et des coupes possibles. La défense peut entamer atout pour
chasser le Petit ou épuiser les atouts du preneur. Quand l'IA détient le Petit, elle
privilégie une coupe sûre et peut le conserver pour le dernier pli lorsqu'il est maître.
Elle préfère poser l'Excuse sur un pli perdu et cherche à s'en défaire avant le dernier pli.

## Informations utilisées

La fonction `choose(view, memory?)` reçoit le `PlayerView` du siège actif et, si fourni,
son état PRNG. Elle rend une action légale et le nouvel état PRNG. La connaissance du jeu
se reconstruit avec la main, le pli en cours et le journal de la donne. Elle déduit les
couleurs manquantes à partir des renonces, retrouve les cartes jouées, les atouts écartés
qui ont été montrés, les bouts tombés et les atouts localisés par les poignées et le chien.
Le preneur peut reconstituer son propre écart à partir de sa main distribuée, du chien
révélé et de ses cartes jouées. Les cartes encore inconnues peuvent être en réserve,
ce qui rend conservateurs les comptes d'atouts et de cartes maîtresses.

À cinq, les niveaux heuristiques préfèrent appeler une figure absente de leur main.
Ils choisissent la figure admissible la plus haute, du roi au valet, dans leur
couleur la plus longue parmi les appels de ce rang. Si toutes les cartes appelables
sont en main, ils appellent une carte détenue.

Le détenteur de la carte appelée joue avec le preneur dès le premier pli. L'IA
reconnaît la carte dans sa main ou dans ses propres jeux du journal de la donne.
Les autres sièges s'appuient sur le partenaire révélé dans la vue. Une carte appelée
montrée au chien indique que le preneur joue seul. Un siège au camp encore inconnu
peut menacer un pli et ne reçoit pas de défausse de points volontaire.

Le test d'équité rejoue le même préfixe avec des cartes cachées permutées entre deux
adversaires et le chien, sur 120 positions à trois et à cinq et 240 à quatre. À cinq,
120 positions supplémentaires échangent la carte appelée entre deux détenteurs
cachés. Les tests comparent les vues et les décisions des niveaux jouables avec le même
PRNG. Le contrôle TypeScript vérifie que les politiques refusent un `GameState`.

## Recherche de Confirmé et d’Expert

L’échantillonneur part de la vue du joueur et du journal de la donne. L’échantillonneur
reconstruit les mains et la réserve compatibles avec les cartes vues, les
effectifs des sièges, les poignées et les absences déduites par Confirmé.
Il affecte les cartes par couleur en commençant par celles dont les destinations
sont les plus contraintes. Il pondère les destinations par leurs places libres
et borne le retour arrière. Le moteur rejoue le préfixe public pour vérifier le
tirage. Quand le chien est montré, ses cartes restent chez le preneur ou dans
l’écart. Après l’écart, le preneur connaît ses cartes écartées et les autres sièges
connaissent les atouts montrés ainsi que les cartes qu’ils peuvent déduire.

Chaque distribution sert à comparer les cartes légales. Confirmé déroule cinq
plis à trois joueurs et quatre à quatre ou cinq joueurs, en comptant le pli en
cours. Avec six cartes ou moins en main, il déroule jusqu’au score. Une donne
terminée est évaluée avec le score du moteur, du point de vue du camp qui joue.

À horizon intermédiaire, Confirmé attribue les demi-points et les bouts des
plis terminés et de la réserve. Il crédite le 21 et l’Excuse encore en main à
leur camp et répartit les autres points disputés à parts égales. La suite
d’atouts maîtres corrige cette estimation. Si le Petit est encore en jeu, la
recherche pondère les deux objectifs de contrat possibles selon sa protection
et estime le bonus au bout quand l’autre camp a épuisé ses atouts. Le gain ou
la chute du contrat sont estimés progressivement autour de l’objectif. Une
décision dispose de 150 ms et tente au plus 32 tirages.

Expert évalue la main d’origine de chaque autre siège à partir de sa note et de
son enchère. Pour une annonce, la plage attendue va du seuil du contrat annoncé
au seuil du contrat suivant. Pour une passe, le seuil de la plus petite annonce
encore légale sert de borne haute. La vraisemblance décroît avec la distance à
cette plage et conserve un plancher pour tenir compte des écarts de stratégie.
La racine carrée de la vraisemblance fixe la probabilité de retenir le tirage.
Cette même racine pondère ensuite son score dans la moyenne, normalisée par la
somme des poids des séries terminées.

Expert déroule toute la donne avec la politique heuristique de Confirmé et compare
les scores de camp en demi-points. À l’écart, il compare aussi jusqu’à trois
écarts légaux obtenus par un échange de carte avec l’écart heuristique. Son budget
cible est de 500 ms.

Les recherches interrogent l’horloge pendant le tirage et le déroulé. Une série
compte quand toutes ses actions candidates ont été évaluées sur la même distribution.
Si l’échéance arrive avant la première série complète, le résultat est le choix
heuristique. Sans horloge injectée, Confirmé tente un tirage et Expert en tente
quatre au jeu de la carte. Expert conserve alors l’écart heuristique. Le PRNG et
le calendrier des points d’arrêt déterminent ensemble le résultat. Les tirages
compatibles suivent la proposition de l’échantillonneur, dont les contraintes
peuvent déjà modifier les fréquences.

### Diagnostic du jeu à trois

Sur 1 500 distributions de `tarot-v04-dev`, une table mixte avec un Confirmé
a été comparée à une table de trois Amateurs jouant les mêmes donnes avec les
mêmes sièges et donneurs. L’enchère et le preneur coïncident à chaque donne.
Le tableau donne la différence du score du siège étudié, en points de tarot
par donne jouée dans le contrat et le rôle indiqués.

| Camp de Confirmé | Contrat | Donnes | Avant | Premier essai |
| --- | --- | ---: | ---: | ---: |
| Attaque | Petite | 221 | +3,00 | +14,73 |
| Attaque | Garde | 203 | −6,48 | +6,40 |
| Attaque | Garde sans | 7 | +8,00 | +57,14 |
| Défense | Petite | 437 | −0,26 | +0,55 |
| Défense | Garde | 421 | +1,61 | +7,12 |
| Défense | Garde sans | 19 | +14,32 | +9,89 |

Aucune Garde contre n’a été jouée dans cet échantillon. Les écarts en Garde
sans portent sur peu de donnes.

## Recherche de Maître

Maître consacre jusqu’à 1 500 ms à une décision. Il tire une distribution par
itération avec le même échantillonneur et les mêmes poids d’enchères qu’Expert.
L’arbre d’information partage les statistiques entre les distributions qui
produisent la même suite d’actions publiques. À chaque nœud, UCB1 combine le
score moyen d’une action avec un terme d’exploration qui tient compte du nombre
de fois où l’action a été disponible. Les nouvelles branches sont déroulées avec
l’heuristique de Confirmé. Chaque action traversée reçoit le score final normalisé
pour le camp du siège qui l’a jouée. Maître choisit l’action la plus visitée à la racine.

Sous le seuil de cinq cartes à trois joueurs, quatre à quatre ou trois à cinq
(seuil inclus), Maître résout chaque distribution tirée jusqu’au score final. Le minimax maximise le
score du preneur en attaque et le minimise en défense. L’élagage alpha-bêta et la
table de transposition évitent de recalculer certaines suites. La décision
maximise le score moyen pondéré du camp du joueur, sur les distributions où
toutes les cartes candidates ont pu être évaluées.

Les deux recherches s’arrêtent à l’échéance et conservent les résultats terminés.
Si aucun résultat complet n’est disponible, Maître reprend la politique d’Expert.
Sans échéance injectée, il tente 32 itérations d’ISMCTS ou quatre tirages de fin
de donne. À calendrier d’arrêt identique, la même vue et le même PRNG donnent la
même décision.

## Calcul à la table

Le Worker reçoit la vue du siège actif, son niveau, son état PRNG et l’échéance
de décision. Le budget cible est de 20 ms pour Débutant, 50 ms pour Amateur et
150 ms pour Confirmé, 500 ms pour Expert et 1 500 ms pour Maître. Lorsque le navigateur
signale moins de 20 % de batterie et aucune recharge, le budget est divisé par deux.

Le délai d’animation s’écoule pendant le calcul. Un changement de position ou le
masquage de l’onglet annule la demande. Au retour, le calcul repart de la vue et
du PRNG conservés. Le navigateur précache le Worker avec le site. En l’absence de
Worker, il utilise la même politique dans le fil principal.

## Tournoi

```sh
npm run build
npm run simulate -- --players 3 --rounds 1000 --seed tarot-tournoi --ai amateur,debutant,debutant --rotate-seats --output tournoi-3.json
npm run simulate -- --players 4 --rounds 1000 --seed tarot-tournoi --ai amateur,debutant,debutant,debutant --rotate-seats --output tournoi-4.json
npm run simulate -- --players 5 --rounds 1000 --seed tarot-tournoi --ai amateur,debutant,debutant,debutant,debutant --rotate-seats --output tournoi-5.json
```

La liste `--ai` contient un niveau par siège et active le tournoi. Le drapeau
`--tournament` reste facultatif. Un seul niveau via `--ai` joue les donnes simples
avec ce niveau à tous les sièges. Chaque indice de donne dérive sa propre graine et son donneur
initial. Avec `--rotate-seats`, les trois, quatre ou cinq parties
partent de la même distribution valide et du même donneur, chaque entrée de la liste
occupant chaque siège une fois. Le PRNG de décision est initialisé par graine et par
siège et repart du même état à chaque rotation. Sans rotation, la liste reste dans
l'ordre donné. Le Petit sec est traité par le moteur avant la première enchère. Une
rotation où tout le monde passe compte pour zéro point à tous les sièges et figure
dans `cancelled.tousPassent`.

- `rounds` compte les distributions comparées, `rotations` les parties par distribution
  et `completed` les parties scorées. `contracts` compte les contrats sélectionnés.
  À cinq, `attack.solo` et `attack.partnered` comptent les donnes scorées avec
  un preneur seul ou accompagné.
- `ai` regroupe les sièges par niveau, qui sert aussi de nom. `deals` compte les
  participations, passes générales comprises. `mean` et `standardDeviation` donnent
  la moyenne et l'écart-type de population du score par participation, en points de
  tarot. `takeFrequency` est une proportion entre 0 et 1. `successByContract` donne
  les prises, les réussites et le pourcentage de réussite par contrat. Le pourcentage
  vaut `null` lorsqu'aucune prise n'a été jouée sous ce contrat.
- `decisions`, `meanDecisionMs`, `p50DecisionMs`, `p95DecisionMs` et `maxDecisionMs`
  décrivent le nombre et le temps des décisions par niveau, une fois la vue construite.
  Ces mesures figurent aussi dans le rapport des donnes simples.
- `comparison` suit la première entrée de `--ai`. Pour chaque distribution, on
  calcule son score moyen sur les rotations moins le score moyen des autres
  entrées. Le rapport donne la moyenne et l'écart-type d'échantillon de ces écarts.
  La statistique `z` divise la moyenne par l'erreur standard (écart-type divisé par
  la racine du nombre de distributions). Elle vaut `null` si l'écart-type est nul.
- `violations` reprend les contrôles du simulateur historique sur les cartes, la légalité,
  les scores et le rejeu. `durationMs`, `engineMsP50` et `engineMsMax` mesurent
  le tournoi et les étapes de construction de la vue et de validation du moteur.

Dans chaque variante, le test de tournoi oppose l'amateur à des débutants sur
`TOURNAMENT_RUNS` distributions (50 par défaut, 1 000 en CI). Les sièges tournent,
toutes les violations doivent être à zéro et l'écart moyen doit être strictement
positif. Le test à quatre contre trois aléatoires utilise 50 distributions.

## Comparaison de deux niveaux (T02)

La campagne utilise un effectif fixé à 20 000 donnes par paire et par variante,
une graine fixe et des sièges tournants. À quatre, chaque niveau joue sur deux
sièges. Le premier niveau occupe un siège à trois et deux sièges à cinq. Le
simulateur joue une partie par indice et change l’affectation des niveaux aux
sièges à chaque indice. Le score par donne d’un niveau est sa moyenne par siège.
Les passes générales comptent pour zéro. Le critère de réussite est une borne basse strictement
positive pour `comparison.confidence95`, l’intervalle normal à 95 % calculé
sur les différences appariées.

Les campagnes de force et de temps utilisent les budgets cibles du registre.
Pour les mesures de temps T03, relever par niveau `p50DecisionMs`,
`p95DecisionMs` et `maxDecisionMs`. Le 95e percentile doit rester au plus au budget cible et le
maximum au plus à 110 % de celui-ci.

`--shard i/n` sélectionne les indices globaux congrus à `i` modulo `n` en
commençant à zéro, avec la même graine et la même rotation pour chaque indice
que dans une campagne entière. `rounds` reste l’effectif global et
`comparison.deals` indique l’effectif du morceau. Les champs `scoreMoments`
par niveau et `comparison.moments` contiennent `n`, `sum` et `sumSquares`.
Un morceau conserve aussi les durées individuelles pour recalculer les
percentiles sur l’ensemble des observations. La fusion exige tous les indices,
agrège les compteurs et additionne les durées de calcul des morceaux. Les
durées dépendent des conditions d’exécution et, avec une échéance réelle,
peuvent aussi faire varier le nombre de séries terminées et les actions choisies.

Exécuter le bloc Bash suivant pour les paires et variantes de l’oracle.
Chaque morceau peut être lancé dans un processus indépendant.

```bash
npm run build

campagne() {
    local joueurs=$1 paire=$2 prefixe i
    prefixe="force-${paire/,/-}-$joueurs"
    for i in {0..7}; do
        npm run simulate -- --players "$joueurs" --rounds 20000 --seed tarot-v04-force \
            --compare "$paire" --rotate-seats \
            --shard "$i/8" --output "$prefixe-$i.json" || return
    done
    npm run merge-compare -- --output "$prefixe.json" "$prefixe"-{0..7}.json
}

campagne 4 amateur,debutant
campagne 4 confirme,amateur
campagne 4 expert,confirme
campagne 3 confirme,amateur
campagne 5 confirme,amateur

campagne 4 maitre,expert
campagne 3 maitre,amateur
campagne 5 maitre,amateur
```

### Mesure de Confirmé face à Amateur

La politique introduite par `574554c` est mesurée sur 3 000 donnes par variante
pour chaque graine, avec les budgets du registre et les sièges tournants.
La graine de confirmation est réservée à la version retenue. L’effectif de
ces campagnes est inférieur aux 20 000 donnes du protocole complet.

```bash
npm run build
for graine in tarot-v04-dev tarot-v04-force; do
    for joueurs in 3 4 5; do
        rapport="confirme-amateur-$graine-${joueurs}j"
        export graine joueurs rapport
        seq 0 9 | xargs -P 10 -I{} bash -c '
            taskset -c "$1" node dist/simulator/simulate.js --players "$joueurs" \
                --rounds 3000 --seed "$graine" --compare confirme,amateur --rotate-seats \
                --breakdown --shard "$1/10" --output "$rapport-$1.json"
        ' _ {}
        npm run merge-compare -- --output "$rapport.json" "$rapport"-{0..9}.json
    done
done
```

| Joueurs | Développement, écart [IC à 95 %] | Confirmé, p95 / max (ms) | Confirmation, écart [IC à 95 %] | Confirmé, p95 / max (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 3 | +10,11 [+5,45 ; +14,78] | 142,58 / 147,74 | +9,58 [+4,94 ; +14,22] | 142,58 / 153,51 |
| 4 | +8,78 [+4,12 ; +13,44] | 142,57 / 148,94 | +14,44 [+9,82 ; +19,06] | 142,57 / 147,77 |
| 5 | +10,83 [+5,94 ; +15,73] | 142,57 / 185,72 | +10,19 [+4,90 ; +15,48] | 142,57 / 147,25 |

Les écarts sont exprimés en points de tarot par donne. Les six mesures ne
relèvent aucune violation du moteur. Les six p95 restent sous 150 ms. Le
maximum de 185,72 ms en développement à cinq dépasse la tolérance de 165 ms.
Six décisions sur 99 314 dépassent cette tolérance dans cet essai. Les trois
maximums de confirmation sont inférieurs à 165 ms.

- 3 joueurs. [développement](simulations/tarot-v04-confirme-amateur-dev-3j.json) · [confirmation](simulations/tarot-v04-confirme-amateur-force-3j.json)
- 4 joueurs. [développement](simulations/tarot-v04-confirme-amateur-dev-4j.json) · [confirmation](simulations/tarot-v04-confirme-amateur-force-4j.json)
- 5 joueurs. [développement](simulations/tarot-v04-confirme-amateur-dev-5j.json) · [confirmation](simulations/tarot-v04-confirme-amateur-force-5j.json)

À quatre joueurs, la comparaison exploratoire Expert moins Confirmé porte sur
450 donnes et donne −4,23 points par donne, avec un IC à 95 %
de [−16,05 ; +7,60]. [Rapport](simulations/tarot-v04-expert-confirme-dev-4j.json)

Sur les mêmes distributions et sièges, avec quatre Amateurs, l’écart entre
les deux groupes est de −11,23. L’écart Expert moins Confirmé
corrigé de cette référence est de +7,00 points par donne.

Sur 80 autres distributions de `tarot-v04-dev` (indices 450 à 529), chaque
donne est jouée deux fois en échangeant les sièges d’Expert et de Confirmé.
La moyenne des deux écarts orientés Expert moins Confirmé donne −1,68 points
par donne, avec un IC à 95 % de [−13,18 ; +9,83].
[Rapport](simulations/tarot-v04-expert-confirme-croise-4j.json)

Sur 40 donnes à cinq avec un seul processus, le p95 et le
maximum de Confirmé sont de 142,57 ms et 146,27 ms.

### Campagne finale de la V0.4

La campagne finale couvre les huit paires de l’oracle, sur `f3e7e4f`, avec la
graine `tarot-v04-force`, les budgets du registre et les sièges tournants. Les
morceaux sont joués par 18 processus en parallèle sur une machine sans autre
charge. Seule la paire Amateur–Débutant garde l’effectif de 20 000 donnes. Les
autres effectifs sont réduits pour tenir la durée de calcul, à budget réel.
L’intervalle de chaque paire est donc donné tel quel, sans nouvelle campagne.

| Paire | Joueurs | Donnes | Écart [IC à 95 %] | Verdict | Premier, p95 / max (ms) | Second, p95 / max (ms) |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| Amateur–Débutant | 4 | 20 000 | +21,65 [+19,85 ; +23,46] | réussi | 0,06 / 19,50 | 0,06 / 19,78 |
| Confirmé–Amateur | 3 | 6 000 | +10,00 [+6,72 ; +13,27] | réussi | 143 / 154 | 0 / 4 |
| Confirmé–Amateur | 4 | 6 000 | +11,51 [+8,25 ; +14,76] | réussi | 143 / 151 | 0 / 3 |
| Confirmé–Amateur | 5 | 6 000 | +7,44 [+3,63 ; +11,25] | réussi | 143 / 156 | 0 / 4 |
| Expert–Confirmé | 4 | 4 300 | +10,10 [+6,25 ; +13,94] | réussi | 485 / 516 | 143 / 149 |
| Maître–Expert | 4 | 4 300 | +3,31 [−0,63 ; +7,26] | non conclusif | 1 485 / 1 515 | 485 / 492 |
| Maître–Amateur | 3 | 800 | +21,89 [+12,77 ; +31,00] | réussi | 1 485 / 1 500 | 0 / 5 |
| Maître–Amateur | 5 | 800 | +20,59 [+9,85 ; +31,33] | réussi | 1 485 / 1 494 | 0 / 5 |

Les écarts sont exprimés en points de tarot par donne, pour le premier niveau
de la paire. Le verdict suit le critère T02 : la borne basse doit être
strictement positive. Maître–Expert n’atteint pas ce critère. Sa demi-largeur
est de 3,94 points. Les huit rapports ne relèvent aucune violation du moteur.
Tous les p95 restent sous le budget. Tous les maximums restent sous 110 % du budget.

- [Amateur–Débutant, 4 joueurs](simulations/tarot-v04-finale-amateur-debutant-4j.json)
- Confirmé–Amateur : [3 joueurs](simulations/tarot-v04-finale-confirme-amateur-3j.json) · [4 joueurs](simulations/tarot-v04-finale-confirme-amateur-4j.json) · [5 joueurs](simulations/tarot-v04-finale-confirme-amateur-5j.json)
- [Expert–Confirmé, 4 joueurs](simulations/tarot-v04-finale-expert-confirme-4j.json)
- [Maître–Expert, 4 joueurs](simulations/tarot-v04-finale-maitre-expert-4j.json)
- Maître–Amateur : [3 joueurs](simulations/tarot-v04-finale-maitre-amateur-3j.json) · [5 joueurs](simulations/tarot-v04-finale-maitre-amateur-5j.json)

## Calibrage des enchères

```sh
npm run calibrate -- --players 3
npm run calibrate -- --players 5
```

À trois et à cinq, la grille compare huit jeux de seuils sur 200 distributions
de `tarot-calibrage-<N>`, avec rotation des sièges. Elle combine quatre seuils
de Petite et deux séries d'écarts pour les autres contrats (`+7/+23/+36` et
`+10/+28/+43`). À l'entraînement, les débutants appliquent les seuils historiques
à quatre. Pour la validation sur les 200 distributions inédites de
`tarot-validation-<N>`, les deux niveaux utilisent les seuils retenus.

| Joueurs | Seuils retenus | Écart d'entraînement | Écart de validation |
| ---: | --- | ---: | ---: |
| 3 | 32/39/55/68 | +21,46 | +18,31 |
| 4 (V0.2) | 34/41/57/70 | +13,51 | +20,60 |
| 5 | 28/35/51/64 | +13,96 | +9,20 |

Les écarts sont exprimés en points de tarot. À quatre, les chiffres historiques
proviennent de l'entraînement contre `amateur-penalite` et `amateur-v02` sur
`tarot-calibrage` (200 distributions) et de la validation contre les débutants
sur `tarot-validation` (1 000 distributions, `z = 12,75`). La commande avec
`--players 4` évalue le seul jeu de seuils historique sur les nouvelles graines.

### Détail historique à quatre

| Adversaire (×3) | Écart du candidat | z | Petite | Garde | Garde sans | Garde contre |
|---|---:|---:|---:|---:|---:|---:|
| `amateur-penalite` | +7,43 | 2,08 | 18/40 (45,0 %) | 59/83 (71,1 %) | 3/5 (60,0 %) | 0 prise |
| `amateur-v02` | +19,60 | 3,83 | 13/22 (59,1 %) | 51/73 (69,9 %) | 3/5 (60,0 %) | 0 prise |

Les colonnes de contrat donnent les réussites du candidat rapportées à ses prises.

La validation oppose l'amateur à trois débutants sur 1 000 distributions inédites
de la graine `tarot-validation`, avec quatre rotations par distribution.

```sh
npm run build
npm run simulate -- --tournament --players 4 --rounds 1000 --seed tarot-validation --ai amateur,debutant,debutant,debutant --rotate-seats --output tarot-validation.json
```

L'amateur prend 20,25 % de ses participations et le débutant 21,19 % des siennes.
L'écart moyen est de +20,60 points (`z = 12,75`).
Le tournoi a duré 36,0 s et n'a relevé aucune violation.
Les taux de prise sont calculés par participation, passes générales comprises.

| Contrat | Prises amateur | Réussite amateur | Prises débutant | Réussite débutant |
|---|---:|---:|---:|---:|
| Petite | 336 (8,40 %) | 154/336 (45,8 %) | 1039 (8,66 %) | 341/1039 (32,8 %) |
| Garde | 442 (11,05 %) | 328/442 (74,2 %) | 1381 (11,51 %) | 732/1381 (53,0 %) |
| Garde sans | 32 (0,80 %) | 30/32 (93,8 %) | 117 (0,97 %) | 86/117 (73,5 %) |
| Garde contre | 0 (0,00 %) | — | 6 (0,05 %) | 6/6 (100,0 %) |

La mesure de référence hors CI utilise 10 000 distributions et vérifie
`comparison.z ≥ 3` avec la graine `tarot-reference`.

```sh
npm run build
npm run simulate -- --tournament --players 4 --rounds 10000 --seed tarot-reference --ai amateur,debutant,debutant,debutant --rotate-seats --output tarot-reference.json
```

## Diagnostic

Les niveaux `amateur-v02` et `amateur-penalite` conservent les enchères du
diagnostic initial (24/31/47/60 et 28/35/51/64). Le simulateur accepte aussi
`debutant-sans-erreur`, alias historique de `amateur-penalite`.
Les commandes suivantes mesurent l'amateur calibré face au débutant, à
l'amateur historique pénalisé, puis à deux variantes de l'amateur calibré
qui isolent les erreurs à l'écart et au jeu ou le jeu de la carte aléatoire.

```sh
npm run build
npm run simulate -- --tournament --players 4 --rounds 1000 --seed tarot-v0.2 --ai amateur,debutant,debutant,debutant --rotate-seats --breakdown --output diagnostic-debutant.json
npm run simulate -- --tournament --players 4 --rounds 1000 --seed tarot-v0.2 --ai amateur,amateur-penalite,amateur-penalite,amateur-penalite --rotate-seats --breakdown --output diagnostic-penalite.json
npm run simulate -- --tournament --players 4 --rounds 1000 --seed tarot-v0.2 --ai amateur,amateur-erreurs,amateur-erreurs,amateur-erreurs --rotate-seats --breakdown --output diagnostic-erreurs.json
npm run simulate -- --tournament --players 4 --rounds 1000 --seed tarot-v0.2 --ai amateur,aleatoire-jeu,aleatoire-jeu,aleatoire-jeu --rotate-seats --breakdown --output diagnostic-aleatoire-jeu.json
```

- `bidding` rapporte la fréquence de chaque contrat par participation, y compris les
  passes générales, et son taux de réussite. La force est la note heuristique de la main
  distribuée, avant pénalité. Les moyennes portent sur les preneurs finaux et les sièges
  qui ont effectivement passé.
- `discard` mesure les écarts de Petite et de Garde. Une coupe est créée si l'écart retire
  la dernière carte d'une couleur. Un roi ou une dame est sans garde s'il reste seul
  dans sa couleur après l'écart.
- `takerPlay` donne les points de cartes crédités au preneur moins son objectif, les plis
  gagnés par prise et les Petits au bout remportés par chaque camp. `defense` donne le
  score par défense, les points de cartes crédités par le moteur au camp et les Petits
  joués par le preneur sur un pli gagné par la défense. Chaque défenseur compte le
  résultat de son camp.
- `scoreContribution` ventile les points signés en totaux et en contributions par
  participation. La somme des contributions par participation donne la moyenne du
  niveau. À cinq, `partner` compte les participations comme partenaire et
  `scoreContribution` détaille aussi les points marqués dans ce rôle.
  Les moyennes conditionnelles sans observation valent `null`.
- `errors` compte les passages dans la branche d'erreur, même si le tirage retrouve
  le choix heuristique. Le taux de jeu porte sur les choix de carte avec plusieurs
  actions légales. Le total inclut aussi l'écart.

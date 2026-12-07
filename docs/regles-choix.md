# Règles et choix

Le moteur joue à trois, quatre ou cinq joueurs. À cinq, l’attaque peut réunir le
preneur et un partenaire. Les valeurs des cartes, seuils, primes et scores sont
stockés en demi-points entiers. On divise ces valeurs par deux à l’affichage.
Le jeu complet vaut 91 points.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 1–2, § Les cartes. [PDF officiel][fft]

## Distribution

Un mélange Fisher–Yates alimenté par l’état du PRNG répartit uniformément les
78 cartes. Le moteur distribue un paquet par siège à partir du siège après le
donneur. Il pose les cartes du chien une par une entre des paquets, sans prendre
la première ni la dernière carte du jeu. Les positions ci-dessous sont comptées
à partir de 1 dans le paquet mélangé. À trois et quatre joueurs, la sixième
carte du chien est intercalée pendant le dernier tour de paquets.

| Joueurs | Cartes par main | Chien | Paquet FFT | Positions du chien |
| --- | ---: | ---: | ---: | --- |
| 3 | 24 | 6 | 4 | 13, 26, 39, 52, 65, 74 |
| 4 | 18 | 6 | 3 | 13, 26, 39, 52, 65, 75 |
| 5 | 15 | 3 | 3 | 16, 32, 48 |

Une partie neuve utilise les règles V0.4. Une sauvegarde de format moteur 1
reprend avec les règles V0.3 jusqu’à la fin de la partie, dont la distribution
carte par carte avec le chien en fin de paquet et l’Excuse jouable à l’entame
d’un chelem annoncé.

`0.4.1` était une étiquette de préversion jamais publiée dont les sauvegardes
sont reprises en `0.4` uniquement si le rejeu sous ces règles reproduit le même
état à l’étiquette près.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 3, § La distribution, p. 10, § Le jeu à 3 joueurs, et p. 11, § Le jeu à 5 joueurs.

## Petit sec

Le Petit seul parmi les atouts, sans l’Excuse, annule obligatoirement la
distribution avant les enchères. Le donneur suivant redistribue automatiquement.
Le moteur publie la raison de l’annulation sans désigner le siège ni montrer sa main.
Le Petit accompagné de l’Excuse reste jouable.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 4, § La tenue des cartes.

## Enchères

Un seul tour à partir du siège après le donneur. Chaque joueur passe ou dépasse
l’enchère courante. Petite, Garde, Garde sans et Garde contre multiplient la base
et la prime du Petit par 1, 2, 4 et 6. Si tous les sièges passent, le donneur suivant
redistribue.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 4, § Les enchères.

## Chien et écart

En Petite et en Garde, le preneur montre le chien, le prend et écarte autant
de cartes que le chien en contenait. Les rois et les bouts sont protégés. Les
cartes ordinaires admissibles sont prioritaires. Le preneur montre les atouts
écartés. En Garde sans, le chien compte pour l’attaque. En Garde contre, il compte
pour la défense. Les cartes ordinaires de l’écart et le contenu du chien des
surcontrats restent secrets dans la vue, y compris après le score. Les cartes
montrées au chien restent dans le journal public.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 5, § Le chien et l’écart, et p. 11, § Le jeu à 5 joueurs.

## Chelem

Le preneur peut annoncer un chelem après l’écart, ou après les enchères dans les
surcontrats et après l’appel à cinq. L’annonce lui donne l’entame. Le chelem annoncé
rapporte 400 points si l’attaque gagne tous les plis et coûte 200 points sinon.
Le chelem de l’attaque sans annonce rapporte 200 points. Les primes de chelem
s’ajoutent après application du multiplicateur du contrat.

Pendant un chelem annoncé encore réalisable, l’attaque réserve l’Excuse au
dernier pli. À cinq, tant que la carte appelée reste cachée, le preneur qui détient
l’Excuse la réserve tant que les plis publics restent compatibles avec un chelem.
Elle reste donc réservée si un seul autre siège a remporté des plis et pourrait
être son partenaire. Les actions légales ne renseignent ainsi pas sur l’identité
du partenaire. Si le camp de l’Excuse a gagné tous les autres plis, elle remporte
le dernier pli, et le Petit de l’avant-dernier pli est considéré au bout.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 5, § Le chelem.

## Poignées

Les seuils simple, double et triple sont 13, 15 et 18 à trois, 10, 13 et 15 à
quatre, et 8, 10 et 13 à cinq. Le joueur montre exactement le seuil avant sa
première carte. L’Excuse complète une poignée seulement si tous les autres atouts
du joueur sont montrés. Le moteur accepte une poignée par joueur et cumule les primes
de 20, 30 et 40 points au bénéfice du camp qui gagne le contrat, sans
multiplicateur. Si le preneur a les quatre rois et atteint le seuil de la
triple poignée en comptant les atouts écartés, il remontre ces atouts dans
sa triple poignée.

Lorsque le nombre de combinaisons dépasse 64 pour un seuil, la liste des actions
propose uniquement les atouts de plus petit rang nécessaires pour atteindre ce
seuil. Le moteur accepte toute combinaison légale soumise.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 6, § La poignée, p. 10, § Le jeu à 3 joueurs, et p. 11, § Le jeu à 5 joueurs.

## Plis

On fournit à la couleur. Sans la couleur, on coupe si possible. À l’atout, on
monte si possible sur le plus haut du pli, même s’il appartient à un partenaire.
Sinon, on joue un atout inférieur. Sans couleur ni atout, on défausse librement.
Le joueur qui remporte le pli entame le suivant.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 6–7, § Le jeu de la carte.

## Excuse

L’Excuse est jouable sous réserve de la règle du chelem. Si elle entame un pli,
la carte suivante fixe la couleur demandée. Jusqu’à l’avant-dernier pli inclus,
elle reste à son camp. Si l’autre camp remporte le pli, il reçoit directement un
demi-point, même si le camp de l’Excuse n’a encore rien gagné. Au dernier pli,
elle est acquise au camp gagnant du pli et le remporte si son camp a gagné tous
les précédents. Si l’attaque réussit un chelem et que la défense joue l’Excuse
au dernier pli, la défense la conserve pour quatre points. L’attaque reçoit le
demi-point de compensation et l’Excuse compte parmi les bouts de la défense.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 5, § Le chelem, et p. 6–7, § Le jeu de la carte.

## Arrondis et total

Les objectifs de 56, 51, 41 et 36 points dépendent du nombre de bouts, de zéro
à trois. Le demi-point va au camp gagnant. Pour un objectif de 41, 40,5 donne une
chute d’un point, 41 une réussite sans écart et 41,5 une réussite d’un point.
Seul le calcul du score arrondit l’écart. On y ajoute la base de 25 points,
puis on applique le signe et le multiplicateur du contrat avant d’ajouter
les primes signées.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 7–8, § Le calcul des scores, p. 10, § Le jeu à 3 joueurs, et p. 12, § Le jeu à 5 joueurs.

## Petit au bout

Le Petit au dernier pli rapporte 10 points multipliés par le contrat au camp
qui remporte ce pli, indépendamment de la réussite du contrat. Si l’Excuse
remporte le dernier pli en chelem, le Petit de l’avant-dernier pli compte aussi.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 5, § Le chelem, et p. 6, § Le petit au bout.

## Jeu à 3

Le preneur joue contre deux défenseurs en 24 plis. Le chien comporte six cartes
et les poignées demandent 13, 15 ou 18 cartes.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 10, § Le jeu à 3 joueurs.

## Jeu à 5 : appel et partenaire

Le preneur appelle publiquement une carte avant que le chien puisse être révélé.
Il peut appeler tout roi, une dame s’il possède les quatre rois, ou un cavalier
s’il possède aussi les quatre dames. Le règlement permet un appel au valet avec
quatre grands mariages. Le moteur interprète cette condition comme la possession
des quatre rois, des quatre dames et des quatre cavaliers.
Le détenteur de la carte appelée devient
son partenaire. Si le preneur la détient ou si elle est au chien, il joue seul.
La vue identifie le partenaire dès que la carte appelée est jouée. Un appel
au chien caché en Garde sans ou contre reste secret jusqu’au score.

La première carte jouée de la donne ne peut être de la couleur appelée que si
c’est la carte appelée ou si le joueur n’a pas d’autre jeu légal. La restriction
cesse dès cette première carte, y compris si c’est l’Excuse.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 6, § Le jeu de la carte, et p. 11, § Le jeu à 5 joueurs.

## Répartition des points

Le total signé `t` est calculé du point de vue du preneur. Chaque défenseur
marque `−t` et la somme de la table est nulle.

| Variante | Preneur | Partenaire |
| --- | ---: | ---: |
| 3 joueurs | `2t` | — |
| 4 joueurs | `3t` | — |
| 5 joueurs, attaque à deux | `2t` | `t` |
| 5 joueurs, preneur seul | `4t` | — |

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 8, § La marque en donnes libres, p. 10, § Le jeu à 3 joueurs, et p. 12, § Le jeu à 5 joueurs.

## Donneur et fin de partie

Les sièges croissent modulo le nombre de joueurs, dans le sens inverse des
aiguilles d’une montre. Le siège après le donneur ouvre les enchères et entame
sans annonce de chelem. Le donneur avance après chaque donne, annulée ou jouée.
Le premier donneur est au siège zéro par défaut. Seules les donnes scorées
comptent dans le nombre de donnes configuré. Le moteur enchaîne les donnes et
cumule les scores. Le dernier score reste consultable jusqu’au suivant.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 3–4, § La distribution et § Les enchères, p. 5, § Le chelem, et p. 6, § Le jeu de la carte.

## Écarts entre le texte et les choix

- **Table avec un mort.** Le préambule du jeu à cinq décrit aussi une table à quatre
  avec un mort tournant. Le moteur utilise cinq sièges actifs avec appel.
- **Demi-point à quatre.** Le paragraphe sur la marque à quatre ne précise pas
  l’arrondi. Le moteur applique à quatre la règle donnée pour trois et cinq.
- **Chelem de la défense.** Le moteur applique la prime comme −200 points dans
  `t` (−400 demi-points), soit +200 points par défenseur conformément à la
  répartition. La pénalité d’un chelem annoncé et chuté se cumule avec cette prime.
- **Petit sec.** Le moteur redistribue automatiquement sans exposer la main du
  Petit sec.
- **Excuse.** La compensation est immédiate. En cas de chelem annoncé à cinq,
  la réservation de l’Excuse chez le preneur tient compte des informations
  qu’il peut connaître avant la révélation du partenaire.

- **Entame à cinq.** La couleur appelée est permise si aucune autre carte
  ne peut être jouée.
- **Chien caché et écart.** La vue garde leur contenu secret après le score,
  hormis les atouts écartés déjà montrés. Le résultat de l’appel devient public.

Source — Règlement officiel de la FFT (texte relevé le 2026-12-04), p. 3, § La distribution, p. 4, § La tenue des cartes, p. 5, § Le chelem, p. 6, § La poignée, p. 6–7, § Le jeu de la carte, p. 8, § La marque en donnes libres, p. 10, § Le jeu à 3 joueurs, et p. 12, § Le jeu à 5 joueurs.

[fft]: https://fftarot.fr/assets/documents/Reglement%20FFT.pdf

## Durée de la partie dans l’interface

| Joueurs | Nombre de donnes | Par défaut |
| --- | --- | --- |
| 3 | 3, 6, 9 ou 15 | 3 |
| 4 | 1, 4, 8 ou 16 | 4 |
| 5 | 5, 10 ou 15 | 5 |

À trois et à cinq, les durées sont des multiples du nombre de joueurs pour que
chacun donne autant de fois. Quinze donnes restent proches des seize d’origine.
À quatre, l’accueil conserve les valeurs d’origine.

Changer le nombre de joueurs rétablit la durée par défaut de la variante,
sauf si « Durée libre » est sélectionnée. Ce choix est disponible pour les
trois variantes. Avec `rounds: 'libre'`, le moteur redistribue après chaque donne
scorée jusqu’à l’action rejouable `{ type: 'finish', player: 0 }`. Cette action
arrête la partie depuis la feuille de score. Une donne en cours ne marque
aucun point et le classement reprend le cumul des donnes terminées.

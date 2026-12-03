# Comment fonctionne la recherche

La page de recherche affiche un nombre derrière chaque découverte. Le jeu ne dit jamais ce qu'il signifie, pourquoi la recherche est parfois lente et pourquoi elle s'arrête parfois.

## Ce qu'il faut

- Ce bâtiment, avec un savant à l'intérieur : [[building:46]].
- Une découverte que tu y as choisie et lancée.
- Une part des recettes de la ville, réglée avec le curseur de recherche dans les [finances](finances.html).

Chaque ville travaille à une seule découverte à la fois. Plusieurs villes ayant un laboratoire peuvent travailler à des découvertes différentes. Le résultat appartient à tout le peuple.

## Ce que signifie le nombre

Le nombre est le **prix total en or**. Rien n'est payé au lancement. La ville paie petit à petit, et la recherche avance avec chaque versement : une découverte à 80 pièces d'or en est à 50 % quand 40 y ont été versées.

Le curseur décide donc seulement **à quelle vitesse** cela avance. Le prix reste le même. Les 30 découvertes du jeu de base coûtent ensemble 10428 pièces d'or à un peuple.

En coulisses, la ville fait un pas toutes les 3 secondes. Chaque pas vaut un dixième du montant réglé pour un tour. L'or est retiré à la fin du tour.

Un exemple : une ville encaisse 200 pièces d'or par tour et recherche l'agriculture pour 80.

| Curseur | Or par tour | Terminé après |
|---|---|---|
| 10 % | 20 | 2 minutes |
| 25 % | 50 | 48 secondes |
| 50 % | 100 | 24 secondes |
| 100 % | 200 | 12 secondes |

Le dernier pas est toujours facturé en entier, une découverte peut donc coûter quelques pièces de plus.

Quand un savant travaille aussi dans ce bâtiment, chaque pas devient moitié plus grand et moitié plus cher : [[building:47]]. La recherche va alors **une fois et demie plus vite pour le même prix**, et elle prend par tour jusqu'à une fois et demie l'or affiché sur la page des finances.

Ce bâtiment aide aussi, car il augmente les recettes et donc le montant derrière chaque pour cent : [[building:49]].

Un nouveau réglage du curseur compte à partir du tour suivant.

## Quand l'or ne suffit pas

Avant chaque pas, le jeu vérifie que la caisse contient **plus que le montant entier d'un tour**. Sinon, le pas est sauté :

- Rien n'est facturé et rien n'est perdu. La découverte reste choisie et reprend d'elle-même dès qu'il y a assez d'or.
- Le jeu ne te le dit pas, et la page des finances continue d'afficher le montant comme s'il était dépensé.
- Un curseur haut s'arrête donc plus tôt. Avec 100 pièces d'or par tour et 90 dans la caisse, la recherche est arrêtée. Avec 40 par tour, elle continuerait.

La recherche s'arrête aussi tant que le laboratoire n'a pas de savant. Avec le curseur à 0, les pas n'ajoutent rien. Le conseiller ne s'en plaint qu'au moment où tu lances la recherche.

## Interrompre et choisir à nouveau

- Pour changer de découverte, interromps d'abord celle en cours. Sa progression est gardée, mais l'or n'est pas rendu.
- Les pas déjà faits pendant le tour en cours sont encore facturés à sa fin.
- Quand une découverte est terminée, aucune autre ne commence d'elle-même. Jusqu'à ce que tu choisisses la suivante, la recherche ne coûte rien, où que soit le curseur.
- Une découverte à laquelle travaille une autre de tes villes n'est pas dans la liste.
- Si tu perds le laboratoire, la progression est gardée.

## Les différences entre éditions

En Classique, la liste n'affiche que les deux tiers du prix quand une bibliothèque est en service, exactement comme l'original. Le prix total est facturé quand même. L'Enhanced Edition affiche le vrai prix. Elle tient aussi la liste à jour pendant la recherche, ce que Classique ne fait qu'à la réouverture de la page ou quand tu appuies sur un de ses boutons.

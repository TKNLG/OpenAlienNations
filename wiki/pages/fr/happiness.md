# Besoins et satisfaction

La satisfaction détermine la vitesse à laquelle une ville grandit et le nombre de criminels qu'elle produit. Le jeu l'affiche sur la page des besoins, mais n'explique jamais comment elle se calcule.

## Ce qui compte

Trois choses comptent autant :

- **La nourriture.** Note maximale quand la ville a au moins la réserve d'un tour : une nourriture pour cinq habitants. Un tour dure environ 30 secondes à vitesse normale.
- **Les besoins ouverts.** Aucun ouvert vaut 100, un ouvert 50, deux 33, trois 25.
- **La criminalité.** Chaque criminel retire sa part de la population.

L'argent de la motivation s'ajoute par-dessus, jusqu'à 100. Le fonctionnement est expliqué [plus bas](#le-curseur-de-motivation).

| Situation, avec assez de nourriture et sans criminels | Satisfaction |
|---|---|
| Aucun besoin ouvert | 100 |
| Un besoin ouvert | 83 |
| Deux besoins ouverts | 77 |
| Trois besoins ouverts | 75 |
| Aucun besoin ouvert, mais aucune nourriture | 66 |

## Ce que le peuple demande

Un besoin s'ouvre quand la ville atteint une taille, et se ferme quand le bâtiment est **occupé**. Un bâtiment vide ne sert à rien.

| Bâtiment | Demandé la première fois à | Le deuxième à |
|---|---|---|
| [[building:58]] | 15 habitants | 33 |
| [[building:51]] | 25 habitants | 55 |
| [[building:54]] | 31 habitants | 68 |
| [[building:59]] | 35 habitants | 77 |
| [[building:57]] | 45 habitants | 99 |

Chaque bâtiment de plus multiplie la dernière limite par 2,2.

Les produits de luxe comptent aussi comme besoins, mais c'est la réserve qui les ferme et non un bâtiment : le besoin reste ouvert tant que la ville n'en a pas en stock. Une ville demande le produit de son propre peuple à partir de 30 habitants. Ceux des autres peuples suivent à 45 et 75, quand ces peuples sont dans la partie. Dans l'Enhanced Edition, ces deux-là comptent ensemble comme un seul besoin ouvert, voir [plus bas](#les-diffe-rences-entre-e-ditions).

La page des besoins montre au plus quatre besoins, les produits de luxe d'abord. Les autres besoins ouverts comptent quand même.

## Ce que fait la satisfaction

- **À 80 ou plus**, chaque maison ayant une place libre a une naissance à chaque contrôle, environ une fois par minute. En dessous, cela n'arrive que parfois : une fois sur trois à partir de 70, une sur quatre à partir de 60, une sur cinq à partir de 50, et ainsi de suite.
- **À 90 ou plus**, moins de nouveau-nés deviennent criminels. Sous 90, cela arrive quand la population avant la naissance est un multiple de 9, à partir de 90 seulement aux multiples de 18.
- **Sous 50**, les bâtiments se dégradent lentement. Sous 30, deux fois plus vite.

La satisfaction ne change ni la vitesse de travail ni les impôts, et personne ne quitte une ville insatisfaite.

## Le curseur de motivation

[[slider:20]]

Le curseur se trouve dans les [finances](finances.html) et vaut pour une seule ville. Il ajoute environ **un point de satisfaction par pour cent**, jusqu'à 100. Il ne ferme aucun besoin et n'enlève aucun criminel : le peuple continue donc de demander.

- **Ce qu'il coûte :** la même part des impôts de la ville, à chaque tour. Avec 200 pièces d'or de recettes, 10 % font 20 pièces d'or par tour.
- **Quand il ne coûte rien :** tant que la ville est à 100 sans lui. La page des finances affiche alors le montant entre parenthèses, et tu peux laisser le curseur en place.
- **Quand il agit :** un nouveau réglage compte à partir du tour suivant.
- **L'arrondi :** le montant est arrondi à la pièce inférieure, les petites villes reçoivent donc moins. Avec 28 pièces d'or de recettes, 10 % font 2 pièces et n'ajoutent que 7 points.
- **Quand l'or manque :** si la caisse ne peut pas payer le montant, rien n'est retiré et les points s'ajoutent quand même. L'original fait de même.

Les seuils importants sont 80 et 90. Au-dessus de 90, plus rien ne s'améliore, sauf dans les missions qui demandent 100. Voici ce que le curseur doit ajouter avec assez de nourriture et sans criminels :

| Besoins ouverts | Sans lui | Pour 80 | Pour 90 | Pour 100 |
|---|---|---|---|---|
| Un | 83 | – | 7 % | 17 % |
| Deux | 77 | 3 % | 13 % | 23 % |
| Trois | 75 | 5 % | 15 % | 25 % |
| Quatre | 73 | 7 % | 17 % | 27 % |
| Cinq | 72 | 8 % | 18 % | 28 % |

À cause de l'arrondi, règle-le un ou deux pour cent plus haut. Dans l'Enhanced Edition, les produits de luxe des autres peuples comptent ici aussi comme un seul besoin.

## Les différences entre éditions

La plupart de ces règles sont les mêmes en Classique et dans l'Enhanced Edition. L'Enhanced Edition change deux choses :

- **La nourriture est plus facile :** une récolte donne 4 nourritures au lieu de 2.
- **Les produits de luxe des autres peuples comptent comme un seul besoin.** Qu'il en manque un ou les deux, cela compte comme un seul besoin ouvert. S'il manque les deux, une livraison seule ne change donc rien. Une ville qui a tout le reste reste ainsi à 83 même à partir de 75 habitants, assez pour que chaque naissance réussisse. En Classique, elle tombe là à 77. Ces produits ne viennent que des autres peuples, et les marchands ne commercent qu'avec les peuples avec lesquels tu es en paix. La page des besoins montre quand même chacun d'eux comme un besoin.

Les villes des joueurs ordinateurs comptent toujours comme entièrement satisfaites.

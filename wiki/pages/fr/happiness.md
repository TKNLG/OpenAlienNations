# Besoins et satisfaction

La satisfaction détermine la vitesse à laquelle une ville grandit et le nombre de criminels qu'elle produit. Le jeu l'affiche sur la page des besoins, mais n'explique jamais comment elle se calcule.

## Ce qui compte

Trois choses comptent autant :

- **La nourriture.** Note maximale quand la ville a au moins la réserve d'un tour : une nourriture pour cinq habitants. Un tour dure environ 28 secondes à vitesse normale.
- **Les besoins ouverts.** Aucun ouvert vaut 100, un ouvert 50, deux 33, trois 25.
- **La criminalité.** Chaque criminel retire sa part de la population.

L'argent de la motivation (à régler dans les finances) s'ajoute par-dessus, jusqu'à 100.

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

Les produits de luxe comptent aussi comme besoins, mais c'est la réserve qui les ferme et non un bâtiment : le besoin reste ouvert tant que la ville n'en a pas en stock. Une ville demande le produit de son propre peuple à partir de 30 habitants. Ceux des autres peuples suivent à 45 et 75, quand ces peuples sont dans la partie.

## Ce que fait la satisfaction

- **À 80 ou plus**, chaque maison ayant une place libre a une naissance à chaque contrôle, environ une fois par minute. En dessous, ce n'est qu'une probabilité.
- **À 90 ou plus**, moins de nouveau-nés deviennent criminels. Sous 90, cela arrive quand la population avant la naissance est un multiple de 9, à partir de 90 seulement aux multiples de 18.
- **Sous 50**, les bâtiments se dégradent lentement. Sous 30, deux fois plus vite.

La satisfaction ne change pas la vitesse de travail, et personne ne quitte une ville insatisfaite.

## Les différences entre éditions

Ces règles sont les mêmes en Classique et en Édition améliorée. Seule la nourriture est plus facile dans l'Édition améliorée : une récolte donne 4 nourritures au lieu de 2.

Les villes des joueurs ordinateurs comptent toujours comme entièrement satisfaites.

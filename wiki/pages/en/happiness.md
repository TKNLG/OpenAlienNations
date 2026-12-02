# Needs and happiness

Happiness decides how fast a town grows and how many criminals it raises. The game shows it on the needs page, but never says how it is worked out.

## What goes into it

Three things count equally:

- **Food.** Full marks when the town has at least one round of food in stock, which is one food for every five residents. A round lasts about 28 seconds at normal speed.
- **Open needs.** Nothing open is 100, one open need 50, two 33, three 25.
- **Crime.** Each criminal takes away their share of the population.

Money for motivation (set under finances) is added on top, up to 100.

| Situation, with enough food and no criminals | Happiness |
|---|---|
| No open need | 100 |
| One open need | 83 |
| Two open needs | 77 |
| Three open needs | 75 |
| No open need, but no food at all | 66 |

## What people ask for

A need opens when the town reaches a size, and closes when the building is **staffed**. An empty building does nothing.

| Building | First asked for at | Second one at |
|---|---|---|
| [[building:58]] | 15 residents | 33 |
| [[building:51]] | 25 residents | 55 |
| [[building:54]] | 31 residents | 68 |
| [[building:59]] | 35 residents | 77 |
| [[building:57]] | 45 residents | 99 |

Each further building multiplies the last limit by 2.2.

Luxuries count as needs too, but stock closes them instead of a building: the need stays open while the town has none in store. A town wants its own nation's luxury from 30 residents. Other nations' luxuries follow at 45 and 75 when those nations are in the game.

## What happiness does

- **At 80 or more**, every home with a free place has a birth each time it checks, about once a minute. Below that it only has a chance.
- **At 90 or more**, fewer newborns turn out to be criminals. Below 90 it happens when the town has a multiple of 9 residents before the birth, from 90 on only at multiples of 18.
- **Below 50**, buildings slowly decay. Below 30 they decay twice as fast.

Happiness does not change how fast people work, and nobody leaves an unhappy town.

## Where the editions differ

These rules are the same in Classic and Enhanced. Only food is easier in the Enhanced Edition: a crop gives 4 food instead of 2.

Computer players' towns always count as fully happy.

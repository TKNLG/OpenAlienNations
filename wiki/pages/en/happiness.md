# Needs and happiness

Happiness decides how fast a town grows and how many criminals it raises. The game shows it on the needs page, but never says how it is worked out.

## What goes into it

Three things count equally:

- **Food.** Full marks when the town has at least one round of food in stock, which is one food for every five residents. A round lasts about 30 seconds at normal speed.
- **Open needs.** Nothing open is 100, one open need 50, two 33, three 25.
- **Crime.** Each criminal takes away their share of the population.

Money for motivation is added on top, up to 100. How that works is explained [further down](#the-motivation-slider).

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

Luxuries count as needs too, but stock closes them instead of a building: the need stays open while the town has none in store. A town wants its own nation's luxury from 30 residents. Other nations' luxuries follow at 45 and 75 when those nations are in the game. In the Enhanced Edition these two count together as one open need, see [below](#where-the-editions-differ).

The needs page shows at most four wishes, luxuries first. Further open needs count all the same.

## What happiness does

- **At 80 or more**, every home with a free place has a birth each time it checks, about once a minute. Below that it only has a chance: one in three from 70 on, one in four from 60 on, one in five from 50 on, and so on.
- **At 90 or more**, fewer newborns turn out to be criminals. Below 90 it happens when the town has a multiple of 9 residents before the birth, from 90 on only at multiples of 18.
- **Below 50**, buildings slowly decay. Below 30 they decay twice as fast.

Happiness does not change how fast people work or what they pay in taxes, and nobody leaves an unhappy town.

## The motivation slider

[[slider:20]]

The slider is under [finances](finances.html) and belongs to one town. It adds about **one point of happiness per percent**, up to 100. It does not close any need and does not remove criminals, so people keep asking.

- **What it costs:** the same share of the town's tax income, every round. With 200 gold income, 10 % is 20 gold per round.
- **When it costs nothing:** while the town is at 100 without it. The finance page then shows the amount in brackets, and you can leave the slider where it is.
- **When it starts:** a new setting counts from the next round.
- **Rounding:** the amount is rounded down to whole gold, so small towns get less. With 28 gold income, 10 % is 2 gold and adds only 7 points.
- **Short of gold:** if the treasury cannot cover the amount, nothing is charged, and the points are added all the same. The original does this too.

The steps that matter are 80 and 90. Above 90 nothing improves any more, except in missions that ask for 100. This is what the slider has to add when there is enough food and there are no criminals:

| Open needs | Without it | For 80 | For 90 | For 100 |
|---|---|---|---|---|
| One | 83 | – | 7 % | 17 % |
| Two | 77 | 3 % | 13 % | 23 % |
| Three | 75 | 5 % | 15 % | 25 % |
| Four | 73 | 7 % | 17 % | 27 % |
| Five | 72 | 8 % | 18 % | 28 % |

Because of the rounding, set it one or two percent higher. In the Enhanced Edition the other nations' luxuries count as one need here too.

## Where the editions differ

Most of these rules are the same in Classic and Enhanced. The Enhanced Edition changes two things:

- **Food is easier:** a crop gives 4 food instead of 2.
- **The other nations' luxuries count as one need.** Missing one or both of them counts as one open need, so with both missing, one delivery alone changes nothing. A town that has everything else stays at 83 from 75 residents on as well, enough for every birth to succeed. In Classic it drops to 77 there. They come only from other nations, and merchants trade only with nations you are at peace with. The needs page still shows each of them as a wish.

Computer players' towns always count as fully happy.

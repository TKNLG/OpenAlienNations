# Wünsche und Zufriedenheit

Die Zufriedenheit bestimmt, wie schnell eine Stadt wächst und wie viele Kriminelle sie hervorbringt. Das Spiel zeigt sie auf der Seite der Wünsche, erklärt aber nie, wie sie berechnet wird.

## Was hineinzählt

Drei Dinge zählen gleich viel:

- **Nahrung.** Volle Wertung, wenn die Stadt mindestens den Vorrat für eine Runde hat: eine Nahrung je fünf Einwohner. Eine Runde dauert bei normaler Geschwindigkeit etwa 30 Sekunden.
- **Offene Wünsche.** Keiner offen zählt 100, einer offen 50, zwei 33, drei 25.
- **Kriminalität.** Jeder Kriminelle zieht seinen Anteil an der Einwohnerzahl ab.

Geld für Motivation kommt obendrauf, bis höchstens 100. Wie das geht, steht [weiter unten](#der-motivationsregler).

| Lage, mit genug Nahrung und ohne Kriminelle | Zufriedenheit |
|---|---|
| Kein Wunsch offen | 100 |
| Ein Wunsch offen | 83 |
| Zwei Wünsche offen | 77 |
| Drei Wünsche offen | 75 |
| Kein Wunsch offen, aber gar keine Nahrung | 66 |

## Was das Volk sich wünscht

Ein Wunsch öffnet sich, wenn die Stadt eine Größe erreicht, und schließt sich, wenn das Gebäude **besetzt** ist. Ein leeres Gebäude nützt nichts.

| Gebäude | Zuerst gewünscht bei | Das zweite bei |
|---|---|---|
| [[building:58]] | 15 Einwohnern | 33 |
| [[building:51]] | 25 Einwohnern | 55 |
| [[building:54]] | 31 Einwohnern | 68 |
| [[building:59]] | 35 Einwohnern | 77 |
| [[building:57]] | 45 Einwohnern | 99 |

Für jedes weitere Gebäude wird die letzte Grenze mit 2,2 malgenommen.

Auch Luxuswaren zählen als Wünsche, aber sie schließt der Vorrat und kein Gebäude: Der Wunsch bleibt offen, solange die Stadt nichts davon auf Lager hat. Die eigene Luxusware wünscht sich eine Stadt ab 30 Einwohnern. Die der anderen Völker folgen bei 45 und 75, wenn diese Völker im Spiel sind. In der Enhanced Edition zählen diese beiden zusammen als ein offener Wunsch, siehe [unten](#wo-sich-die-editionen-unterscheiden).

Die Seite der Wünsche zeigt höchstens vier Wünsche, Luxuswaren zuerst. Weitere offene Wünsche zählen trotzdem.

## Was die Zufriedenheit bewirkt

- **Bei 80 oder mehr** gibt es in jedem Haus mit freiem Platz bei jeder Prüfung eine Geburt, etwa einmal pro Minute. Darunter klappt es nur manchmal: ab 70 in einem von drei Fällen, ab 60 in einem von vier, ab 50 in einem von fünf und so weiter.
- **Bei 90 oder mehr** werden weniger Neugeborene kriminell. Unter 90 passiert es, wenn die Einwohnerzahl vor der Geburt ein Vielfaches von 9 ist, ab 90 nur bei Vielfachen von 18.
- **Unter 50** verfallen Gebäude langsam. Unter 30 doppelt so schnell.

Die Zufriedenheit ändert nicht, wie schnell jemand arbeitet oder wie viel Steuern er zahlt, und niemand verlässt eine unzufriedene Stadt.

## Der Motivationsregler

[[slider:20]]

Der Regler steht unter [Finanzen](finances.html) und gilt für eine Stadt. Er bringt etwa **einen Punkt Zufriedenheit pro Prozent**, bis höchstens 100. Er schließt keinen Wunsch und entfernt keine Kriminellen, das Volk verlangt also weiter danach.

- **Was er kostet:** denselben Anteil der Steuereinnahmen der Stadt, jede Runde. Bei 200 Gold Einnahmen sind 10 % also 20 Gold pro Runde.
- **Wann er nichts kostet:** solange die Stadt auch ohne ihn bei 100 steht. Auf der Finanzseite steht der Betrag dann in Klammern, und du kannst den Regler stehen lassen.
- **Ab wann er wirkt:** Eine neue Einstellung gilt ab der nächsten Runde.
- **Rundung:** Der Betrag wird auf ganzes Gold abgerundet, kleine Städte bekommen deshalb weniger. Bei 28 Gold Einnahmen sind 10 % nur 2 Gold, und das bringt nur 7 Punkte.
- **Zu wenig Gold:** Kann die Kasse den Betrag nicht bezahlen, wird nichts abgezogen, und die Punkte gibt es trotzdem. Das macht auch das Original so.

Wichtig sind die Stufen 80 und 90. Über 90 wird nichts mehr besser, außer in Missionen, die 100 verlangen. So viel muss der Regler bei genug Nahrung und ohne Kriminelle dazugeben:

| Offene Wünsche | Ohne ihn | Für 80 | Für 90 | Für 100 |
|---|---|---|---|---|
| Einer | 83 | – | 7 % | 17 % |
| Zwei | 77 | 3 % | 13 % | 23 % |
| Drei | 75 | 5 % | 15 % | 25 % |
| Vier | 73 | 7 % | 17 % | 27 % |
| Fünf | 72 | 8 % | 18 % | 28 % |

Stell ihn wegen der Rundung ein oder zwei Prozent höher. In der Enhanced Edition zählen die Luxuswaren der anderen Völker auch hier als ein Wunsch.

## Wo sich die Editionen unterscheiden

Die meisten dieser Regeln sind in Klassisch und in der Enhanced Edition gleich. Die Enhanced Edition ändert zwei Dinge:

- **Nahrung ist leichter:** Eine Ernte gibt 4 statt 2 Nahrung.
- **Die Luxuswaren der anderen Völker zählen als ein Wunsch.** Fehlt eine oder fehlen beide, zählt das als ein offener Wunsch. Fehlen beide, ändert eine Lieferung allein also nichts. Eine Stadt, der sonst nichts fehlt, bleibt deshalb auch ab 75 Einwohnern bei 83, genug, dass jede Geburt klappt. In Klassisch fällt sie dort auf 77. Diese Waren gibt es nur bei anderen Völkern, und Händler handeln nur mit Völkern, mit denen du Frieden hast. Die Seite der Wünsche zeigt trotzdem jede davon als Wunsch.

Städte von Computergegnern gelten immer als vollkommen zufrieden.

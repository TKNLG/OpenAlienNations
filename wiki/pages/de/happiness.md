# Wünsche und Zufriedenheit

Die Zufriedenheit bestimmt, wie schnell eine Stadt wächst und wie viele Kriminelle sie hervorbringt. Das Spiel zeigt sie auf der Seite der Wünsche, erklärt aber nie, wie sie berechnet wird.

## Was hineinzählt

Drei Dinge zählen gleich viel:

- **Nahrung.** Volle Wertung, wenn die Stadt mindestens den Vorrat für eine Runde hat: eine Nahrung je fünf Einwohner. Eine Runde dauert bei normaler Geschwindigkeit etwa 28 Sekunden.
- **Offene Wünsche.** Keiner offen zählt 100, einer offen 50, zwei 33, drei 25.
- **Kriminalität.** Jeder Kriminelle zieht seinen Anteil an der Einwohnerzahl ab.

Geld für Motivation (einzustellen bei den Finanzen) kommt obendrauf, bis höchstens 100.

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

Auch Luxuswaren zählen als Wünsche, aber sie schließt der Vorrat und kein Gebäude: Der Wunsch bleibt offen, solange die Stadt nichts davon auf Lager hat. Die eigene Luxusware wünscht sich eine Stadt ab 30 Einwohnern. Die der anderen Völker folgen bei 45 und 75, wenn diese Völker im Spiel sind.

## Was die Zufriedenheit bewirkt

- **Bei 80 oder mehr** gibt es in jedem Haus mit freiem Platz bei jeder Prüfung eine Geburt, etwa einmal pro Minute. Darunter nur mit einer gewissen Wahrscheinlichkeit.
- **Bei 90 oder mehr** werden weniger Neugeborene kriminell. Unter 90 passiert es, wenn die Einwohnerzahl vor der Geburt ein Vielfaches von 9 ist, ab 90 nur bei Vielfachen von 18.
- **Unter 50** verfallen Gebäude langsam. Unter 30 doppelt so schnell.

Die Zufriedenheit ändert nicht, wie schnell jemand arbeitet, und niemand verlässt eine unzufriedene Stadt.

## Wo sich die Editionen unterscheiden

Diese Regeln sind in Klassisch und Erweiterter Edition gleich. Nur Nahrung ist in der Erweiterten Edition leichter: Eine Ernte gibt 4 statt 2 Nahrung.

Städte von Computergegnern gelten immer als vollkommen zufrieden.

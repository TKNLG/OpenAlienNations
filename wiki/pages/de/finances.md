# Steuern und Geld

Alle Städte eines Volkes haben eine gemeinsame Kasse, aber jede Stadt nimmt für sich ein und gibt für sich aus. Die Finanzseite zeigt das Ergebnis, aber nicht, wie es zustande kommt. Du findest sie hier: [[building:40]].

## Steuern

Jeder Einwohner zahlt **7 Gold pro Runde**. Eine Runde dauert bei normaler Geschwindigkeit etwa 30 Sekunden.

- Alle, die in der Stadt zu Hause sind, zahlen: Träger, der Gründer, alle Berufe und die Soldaten.
- **Kriminelle und Obdachlose zahlen nichts.**
- Einen Steuersatz kannst du nicht einstellen, und die Zufriedenheit ändert nichts an den Steuern.
- Eine [[building:49]] mit ihrem Gelehrten bringt **die Hälfte der Steuern noch einmal dazu**. Ihr Unterhalt beträgt 50 Gold, sie lohnt sich also ab 15 Steuerzahlern.

Ein Beispiel: Eine Stadt mit 30 Einwohnern, davon 2 Kriminelle, hat 28 Steuerzahler. Sie bringen 196 Gold pro Runde, mit Bank 294.

## Was abgezogen wird

Die Finanzseite liest sich von oben nach unten:

| Zeile | Was sie bedeutet |
|---|---|
| Einnahmen | Die Steuern, samt Bank |
| Motivationsgelder | Der Anteil, den der Motivationsregler festlegt |
| Forschungsgelder | Der Anteil, den der Forschungsregler festlegt |
| Laufende Kosten | Der Unterhalt aller Gebäude in Betrieb |
| Bilanz | Was die Kasse pro Runde gewinnt oder verliert |

Ein Betrag **in Klammern** ist eingestellt, wird aber gerade nicht ausgegeben: Motivation, solange das Volk auch ohne sie vollkommen zufrieden ist, und Forschung, solange keine Erfindung gewählt ist.

Die Seite rechnet mit den Einwohnern von jetzt. Abgerechnet wird mit denen, die am Ende der Runde da sind.

## Unterhalt

Ein Gebäude, das jemanden für den Betrieb braucht, kostet nur Unterhalt, solange derjenige im Dienst ist. Steht es leer, kostet es nichts und nützt nichts. Alle anderen Gebäude kosten Unterhalt, sobald sie fertig sind.

{{upkeep}}

Wohnhäuser bezahlen sich selbst: Ein kleines kostet 5 Gold und bringt voll belegt 21, ein großes kostet 7 und bringt 63.

## Die beiden Regler

[[slider:20]]

Beide Regler sind Anteile an den Einnahmen **dieser Stadt**. Zusammen können sie nicht über 100 % gehen: Wer den einen erhöht, senkt den anderen. Eine neue Einstellung gilt ab der nächsten Runde.

Was sie bewirken: [der Motivationsregler](happiness.html#der-motivationsregler) und [wie Forschung funktioniert](researching.html).

Gebäude kosten kein Gold, nur Waren. Eine Ausbildung kostet Gold, wenn du sie in Auftrag gibst. Brichst du sie ab, bekommst du es zurück.

## Wenn das Gold ausgeht

- Die Kasse fällt nie unter 0. Was nicht bezahlt werden kann, ist einfach vergessen, Schulden gibt es nicht.
- Solange sie genau 0 ist, verlieren die Gebäude in allen deinen Städten etwa einmal pro Minute 2 Trefferpunkte, bei einer Zufriedenheit unter 30 sogar 4. Unter etwa ein Zehntel ihrer Trefferpunkte fallen sie dadurch nie.
- Die Forschung ruht, bis wieder genug da ist.
- Niemand hört auf zu arbeiten, und niemand zieht weg.

Diese Regeln sind in Klassisch und in der Enhanced Edition gleich.

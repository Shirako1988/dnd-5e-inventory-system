# Lesbareres Aktivitätslog

Das Aktivitätslog ist nach Tagen gegliedert. Jeder Eintrag zeigt ein passendes Symbol, eine verständliche Aktion, die Person und die Uhrzeit. Die Farben unterscheiden Items, Münzen, Taschen, Mitglieder und weitere Kategorien; die Aktion ist zusätzlich immer als Text benannt.

## Änderungen auf einen Blick

- Mengenänderungen und erkannte Bearbeitungen stehen in einer Tabelle mit **Feld**, **Vorher** und **Nachher**. Bei Mengen wird zusätzlich die Differenz angezeigt, etwa **+30** bei 140 auf 170.
- Käufe zeigen **Preis**, **Bezahlt** und **Rückgeld** getrennt. Münzänderungen zeigen die einzelnen Zu- und Abgänge; die vollständigen Bestände vor und nach der Aktion lassen sich aufklappen.
- Münztransfers unterscheiden **Quelle** und **Ziel**. Verkauf und Ressourcenregeneration werden in einzelne Positionen gegliedert. Bei langen Listen können weitere Positionen aufgeklappt werden.
- Namen von Items und Taschen sind hervorgehoben. Technische Kennungen stehen im aufklappbaren **Originaleintrag**.
- Kategorie, Person und Suche lassen sich kombinieren. Die Filter beziehen sich auf die bereits geladenen Einträge. Für weiter zurückliegende Aktionen **Ältere Einträge laden** wählen.
- Das Fenster unterstützt helle und dunkle Darstellung, schmale Displays, Tabulator-Navigation und Schließen mit Escape. Lade- und Fehlerzustände werden ausdrücklich angezeigt.

## Vorhandene Daten und sparsame Abrufe

Die Darstellung verwendet dieselben gespeicherten Logeinträge. Es gibt keine Migration und kein Umschreiben oder Löschen vorhandener Logs. Auch ältere Einträge ohne Kategorie werden angezeigt. Nicht erkannte oder mehrdeutige Textformate bleiben im Wortlaut sichtbar. Der vollständige Originaltext ist bei jedem Eintrag zusätzlich zugänglich.

Die bestehende Firestore-Abfrage und ihre Listener-Bedingungen bleiben gleich: Erst beim Öffnen werden die neuesten 50 Einträge geladen. Jeder bewusste Klick auf **Ältere Einträge laden** erhöht das Limit um 50 bis höchstens 500. Beim Schließen wird der Listener beendet. Suche, Filter, Tagesgruppen, Symbole und aufklappbare Details werden auf dem Gerät verarbeitet und erzeugen keine zusätzlichen Datenbankabfragen oder Bilddownloads.

Die bisherigen Log-Schreibfunktionen, das Datenformat und die Kategoriezuordnung bleiben erhalten. Firestore-Regeln, Inventardaten und Transaktionslogik werden durch die Darstellungsänderung nicht verändert. In der lokalen Demo ist die Ansicht ebenfalls verfügbar; die lokale Sitzungsvergangenheit bleibt beim Schließen und erneuten Öffnen des Fensters erhalten.

## Prüfung und Rückweg

Die Formatierung wurde mit bestehenden Mengen-, Kauf-, Verkaufs-, Transfer-, Taschen- und Ressourcenmeldungen sowie unbekannten älteren Formaten geprüft. Browserprüfungen decken Filter, vollständige Originaltexte, Tastaturbedienung, schmale Ansichten, Ladefehler und 500 Einträge ohne zusätzliche Abrufe ab. Die bisherigen Tests für Inventar, Käufe und Bilder bleiben enthalten.

Vor der Veröffentlichung werden der bisherige Live-Stand, der neue Quellstand, Prüfsummen und ein vollständiges Git-Bundle auf H: und D: sowie im Projektordner gesichert. Ein vorbereiteter Wiederherstellungscommit setzt den Quellstand exakt auf die vorherige Live-Version zurück, ohne die Git-Historie umzuschreiben. Die Sicherung wird in einem frischen Verzeichnis wiederhergestellt und geprüft.

Für den Rückweg ist keine Datenbank-Rückmigration erforderlich.

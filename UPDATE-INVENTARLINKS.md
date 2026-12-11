# Verknüpfte Inventare

## Beim Spielen

- Unter **Bearbeiten → Verknüpftes Inventar** eine Tasche auswählen und speichern. Beim Hinzufügen oder Kaufen eines einzelnen Gegenstands ist das Feld ebenfalls verfügbar.
- Bei einem vorhandenen Stapel wird genau ein Exemplar verknüpft. Änderungen im selben Formular gelten für dieses Exemplar. Mengenänderungen vorher separat speichern.
- Als Gewicht gehört ins Feld das **Eigengewicht**. Wer früher pauschal 300 lb für eine Truhe eingetragen hat, ersetzt diese Zahl beim Verknüpfen durch das Leergewicht. Eine 25-lb-Truhe mit 40 lb Inhalt belastet den Wagen mit 65 lb. Bei Figuren entspricht das Eigengewicht dem Körpergewicht.
- Der Name am Gegenstand öffnet den Inhalt, sofern die Leserechte es erlauben. Im enthaltenen Inventar führt ein Button zurück. Die Anzeige nennt auch die begrenzende äußere Truhe, wenn dort weniger Gewicht frei ist.
- **Verknüpfung lösen → Speichern** lässt das Inventar und seinen Inhalt bestehen. Identische Exemplare können sich wieder zu einem Stapel verbinden. Abweichende Notizen, Bilder und Ladungen bleiben getrennt. Vor einem Verkauf oder dem Löschen zuerst lösen.
- Ein verknüpfter Gegenstand hat Menge 1. Beim Übertragen nimmt er die Verknüpfung mit. Bereits verknüpfte Inventare, das eigene Inventar und Ziele, die einen Kreis ergeben, sind gesperrt.

## Grenzen und Rechte

Bis zu vier Verknüpfungen in Folge sind möglich. Eine Tasche darf viele verschiedene Inventare enthalten. Jede davon darf genau einmal als Inhalt dienen. Nur das Gewicht einschließlich der Münzen wandert nach außen. Der äußere Behälter zählt das Volumen des Gegenstands. Wert, Münzbestand, inneres Volumen und Stückzahlen bleiben im jeweiligen Inventar.

Normale Inventare dürfen überladen sein. Behälter haben harte Grenzen. Bei zwei betroffenen Taschen wird die gemeinsame Gewichtsänderung geprüft. Innerhalb einer vollen Truhe darf man umräumen, wenn das äußere Gewicht gleich bleibt und der neue Platz ausreicht. Käufe berücksichtigen auch das Gewicht des Wechselgelds.

Anlegen, Lösen und Verschieben einer Verknüpfung setzen Bearbeitungsrechte für die beteiligten Inventare voraus. Spieler mit Zugriff auf das innere Inventar können dessen Ladung ändern. Die reine Gewichtsweitergabe an den äußeren Behälter gewährt keine zusätzlichen Rechte auf dessen Inhalt. Das Gewicht eines versteckten Inhalts ist beim verknüpften Gegenstand sichtbar. Ein für Spieler sichtbares Inventar kann in Firebase nicht unter einem nur für den DM sichtbaren Inventar hängen. Vor einem Wechsel der Zielsichtbarkeit Verknüpfungen lösen.

## Daten und Betrieb

Die App ergänzt optionale Felder, wenn Verknüpfungen benutzt werden. Bestehende Gegenstände müssen nicht migriert werden. Das Item enthält `linkedBagId`. Das Ziel hält den Rückverweis `parentLink`. Der übergeordnete Behälter führt `linkedWeights`, `linkedDepths` und `linkedTotal`. `currentWeight` umfasst die gesamte Ladung. `linkRevision` und `linkChanges` dienen der gemeinsamen Prüfung. Mehrere betroffene Taschen und Gegenstände werden in einer Transaktion gespeichert.

Die Anzeige nutzt die vorhandenen Taschenabfragen. Änderungen am Gewicht können zusätzliche Lese- und Schreibzugriffe für die betroffenen übergeordneten Taschen und Prüfzugriffe der Firestore-Regeln auslösen. Keine zusätzlichen Dauerabfragen oder kostenpflichtigen Dienste. Die Regeln prüfen Verweise, Änderungen an den Gewichtssummen, Berechtigungen und Kapazitäten. Wie bisher berechnet die App das direkte Gewicht der einzelnen Gegenstände. Die Regeln summieren nicht bei jedem Speichern sämtliche Items neu.

Der manuelle Export und die erste Sicherung eines aktivierten Mirrors laden die Items aller Taschen sowie bis zu 500 Logeinträge vom Server. Danach aktualisiert der Mirror die Inhalte veränderter Taschen. Bei geänderter Taschenliste wird ein vollständiger Stand geladen. Das verursacht zusätzliche Abrufe bei aktivierter Sicherung. Backups mit Links verwenden Version 3. Alte Sicherungen der Versionen 1 und 2 bleiben lesbar. In alten Dateien können Gegenstände geschlossener Taschen fehlen. Mengen vor dem Import prüfen. Der Import berechnet verschachtelte Gewichte neu. Die DM-Reparatur ist mit Verknüpfungen auf 450 Änderungen in einem Vorgang begrenzt.

## Freigabe und Rückweg

Ausgangscommit `b9aab9e5cae6d416349e358c5eddeab6c1acb92c`. Der lokale Code und die Regeln sind gemeinsam zu verwenden.

1. Vor dem Veröffentlichen den Produktionscommit erneut abgleichen, auf einem eigenen datierten Backup-Branch im Zielrepository sichern und dessen Commit kontrollieren. Auch den aktiven Firebase-Regelstand sichern und prüfen. Ein Git-Backup enthält keine Kampagnendaten.
2. Die geprüften Regeln aus `firestore-secure.rules` vor der App veröffentlichen. Das App-Update als normalen neuen Commit auf main veröffentlichen. Alle Spieler sollen danach neu laden. Alte Clients können bei Änderungen an verknüpften Inventaren abgewiesen werden.
3. Vor jeder Rückkehr den dann aktuellen Code und Regelstand sichern und prüfen. Vor Eingriffen an Kampagnen die vollständigen Nutzerdaten gesondert sichern. Beim Rückweg ausschließlich neue Commits verwenden.
4. Solange keine Verknüpfungen benutzt wurden, kann die App mit einem Gegencommit auf den Ausgangsstand zurück. Danach die vorherigen Regeln wiederherstellen und kontrollieren.
5. Bei bereits genutzten Verknüpfungen die kompatible Version und die Regeln beibehalten, bis in den betroffenen Kampagnen alle Links über die App gelöst wurden. Bei Bedarf zuerst die Anlage neuer Links im kompatiblen Client deaktivieren. Die App beim Lösen von außen nach innen die Summen korrigieren lassen. Inhalte, Münzen und Gewichte kontrollieren. Ohne belegbar abgeschlossene Trennung keine alte Version freigeben. Solange sich das in öffentlichen Kampagnen nicht sicherstellen lässt, einen kompatiblen Korrekturcommit verwenden.
6. Ein kompletter JSON-Import überschreibt die Kampagne in mehreren Schreibvorgängen. Er ist für das einfache Lösen oder die Rückkehr zur vorherigen App-Version nicht nötig.

## Prüfung

Lokale Tests mit `npm test` und `npm run build`. Regeln mit dem Firestore-Emulator im gesonderten Projekt `demo-inventory` und `tests/firestore.test.ts`. Die Tests enthalten auch absichtlich abgewiesene Schreibversuche. Bei einigen dieser Negativfälle meldet der Emulator zusätzlich sein Auswertungslimit. Alle geprüften erlaubten Vorgänge waren erfolgreich, darunter parallele Änderungen, acht Ressourcen, innere und äußere Grenzen, ein Transfer zwischen zwei vierfach verschachtelten Inventaren sowie das Sichern geschlossener Taschen.

Die Bedienung wurde im internen ChatGPT-Browser mit der lokalen Demo geprüft. Es gab keinen Test mit produktiven Kampagnendaten.

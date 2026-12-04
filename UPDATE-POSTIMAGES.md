# Bilder direkt über Postimages hochladen

Im Bilddialog von Items und Taschen gibt es jetzt **Bild hochladen**. Der Knopf öffnet den offiziellen, kostenlosen Postimages-Upload. Nach Auswahl eines einzelnen Bildes übernimmt die App dessen direkten Bildlink automatisch in die Vorschau. Den Ausschnitt wie gewohnt einstellen und **Speichern** wählen.

Ein API-Schlüssel, ein neues Speicherkonto oder ein kostenpflichtiger Firebase-Tarif sind für diesen Weg nicht erforderlich. Der Upload verwendet den von Postimages vorgesehenen Website-Dialog. Postimages nennt aktuell 32 MB als Dateigrenze im kostenlosen Tarif. Standardmäßig ist im Uploaddialog kein Ablaufdatum eingestellt; für normale Inventarbilder diese Einstellung beibehalten.

## Bestehende Bilder und Daten

- Das bisherige Feld `imageUrl` und die vorhandenen Felder für Zoom und Bildposition bleiben bestehen. Vorhandene Bildlinks von Postimages und anderen Hosts funktionieren weiter.
- Links können weiterhin manuell eingefügt werden. Es gibt keine automatische Migration, kein Ersetzen vorhandener URLs und keine zusätzlichen Bilddateien in Firestore.
- Neu hochgeladene Bilder werden ebenfalls als normale HTTPS-Links gespeichert. Auch die vorherige App-Version kann diese Links lesen.
- Die vorhandenen Firestore-Regeln reichen aus und werden bei diesem Update nicht geändert. Bildänderungen laufen mit den bestehenden Berechtigungen und Transaktionen.

## Abbrechen und Rückgängig

- Die automatische Linkübernahme verändert zunächst nur den Entwurf im Bilddialog. **Abbrechen** erhält die bisherige Bildzuordnung samt Ausschnitt.
- Nach **Speichern** lässt sich im erneut geöffneten Bilddialog die **letzte Bildänderung dieser Sitzung** rückgängig machen. Diese Möglichkeit wird im Arbeitsspeicher gehalten und endet beim Neuladen oder Schließen der App.
- Beim Wiederherstellen wird geprüft, ob das gespeicherte Bild noch dem erwarteten Stand entspricht. Ein inzwischen von jemand anderem geändertes Bild wird nicht überschrieben. Mengen, Anwendungen und Münzen bleiben erhalten.
- Abbrechen oder Rückgängig entfernt die Zuordnung im Inventar bzw. stellt sie wieder her. Eine bereits bei Postimages hochgeladene Datei wird dadurch nicht vom Bildhost gelöscht.
- Bei blockierten Pop-ups zeigt die App einen Hinweis. Das manuelle Bildlinkfeld bleibt verfügbar.

## Technischer Rückkanal

Unterstützt werden sowohl die Nachricht des offiziellen Uploadfensters als auch dessen älterer Rückweg über `#postimage_id=…&postimage_text=…`. Die App akzeptiert nur Rückmeldungen des tatsächlich geöffneten Fensters, mit passender zufälliger Sitzungskennung und erlaubter Herkunft. Zurückgegebener Bildcode wird als Text ausgewertet, nicht als HTML ausgeführt. Nur ein direkter HTTPS-Bildlink von `i.postimg.cc` wird automatisch übernommen. Manuell eingegebene bestehende Links unterliegen weiterhin der bisherigen Prüfung.

Die Rückkehrseite bestätigt den Link an das ursprüngliche Fenster und öffnet dort keine zusätzliche Inventarsitzung. Kampagnenkennungen, Suchparameter und URL-Fragmente werden beim Start des Uploaddialogs nicht an Postimages übermittelt. Fremde Skripte werden nicht in die Inventarseite eingebunden.

## Prüfung

- Echter Upload eines eigens erzeugten, inhaltsneutralen Testbildes (640 × 480 Pixel) über den integrierten Codex-Browser: Upload, automatische Linkübernahme und Anzeige erfolgreich. Für das Testbild wurde ein Ablauf nach einer Stunde eingestellt.
- 21 Unit-Tests: unter anderem Rückgabeformate, gefälschte Herkunft, fremde Fenster, alte Sitzungskennungen, ungültige URLs und mehrere Bilder.
- 29 Browser-Prüfpunkte: Altbilder und Ausschnitte, automatische Vorschau, Abbrechen, blockierte Fenster, beide Rückwege, Speichern, Rückgängig bei Items und Taschen, manuelle Fremdhost-Links, Handyansicht und bestehende Inventarfunktionen.
- 32 Firestore-Emulatortests gegen die vorhandenen Regeln, einschließlich Bildwechsel, Wiederherstellen und verweigerten Schreibzugriffen.
- Produktionsbuild erfolgreich.

## Zurück zur vorherigen Version

Vor der Veröffentlichung werden Quellstand, Git-Bundle, Prüfsummen und ein vorbereiteter Rückweg nach `H:\AI\Odysseus-Backups` und `D:\AI\Odysseus-Backups` gesichert. Die releasebezogene Anleitung im Backup nennt den geprüften Wiederherstellungscommit. Dieser wird ohne Umschreiben der Git-Historie veröffentlicht und löst den normalen GitHub-Pages-Build aus.

Für den Rückweg ist keine Datenbankmigration erforderlich. Bereits gespeicherte Bildlinks behalten das bisherige Format.

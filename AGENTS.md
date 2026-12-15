# Regeln

| Regel | Erzwungen durch |
| --- | --- |
| Ausgabe (Version, Build, Datum, Cache-Name) nur in `version.js`. Der Cache-Name folgt aus der Version. Wer die Version ändert, ändert das Datum. | `node scripts/check-release.js` |
| Texte nur im Objekt `I18N`, dieselben Schlüssel in jeder Sprache. | `node scripts/check-i18n.js` |
| Keine Versionsmarke in Kommentaren. | `node scripts/check-comments.js` |

## Übersetzungen prüfen

Einmalig `npm ci` (Node.js ab 18). Danach `node scripts/check-i18n.js` und
`npm run test:i18n`. Der Checker prüft zusätzlich die Verwendung in `t(...)`
und `data-i18n*` sowie Platzhalter und Pluralformen. Dynamische Schlüssel müssen
statisch aus endlichen Listen, Objektliteralen, Verzweigungen oder Template-
Ausdrücken ableitbar sein. Neue nicht auflösbare Ausdrücke werden als Fehler
behandelt; die Auflösung und Regressionstests dann gezielt erweitern.
Die App selbst benötigt weiterhin keine npm-Abhängigkeiten.

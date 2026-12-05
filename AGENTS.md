# Regeln

| Regel | Erzwungen durch |
| --- | --- |
| Ausgabe (Version, Build, Datum, Cache-Name) nur in `version.js`. Der Cache-Name folgt aus der Version. Wer die Version ändert, ändert das Datum. | `node scripts/check-release.js` |
| Texte nur im Objekt `I18N`, dieselben Schlüssel in jeder Sprache. | `node scripts/check-i18n.js` |
| Keine Versionsmarke in Kommentaren. | `node scripts/check-comments.js` |

# Data menu

The data menu is the sheet for backup, import, and the version line. Opening it does not change any counter.

## Sub-features

- `menu-open` opens the sheet from the home screen.
- `menu-version` shows the app name and version.
- `menu-close` returns to the home screen without writing a backup.

## How to get to it (user POV)

- On the home screen, choose the button named `Menü` (`#menuBtn`). Its text contains `Daten`.
- The sheet heading is `Daten`.
- The footer `#mVersion` contains `Zähler` and `Version`.
- Choose `Schließen` (`data-v="no"`) to leave. No file is downloaded.

## Driving it with drive.mjs

Preconditions:

- First-run sheet is dismissed.
- `doctor` reports the same URL.

- **Open.** Click `Menü`. A dialog shows a button `#mExport` and the footer `#mVersion`.
- **Read the version.** `#mVersion` text includes `Zähler` and `Version`. Do not click `#mExport`; that starts a download.
- **Close.** Click `Schließen`. `#home` is visible and `localStorage['zaehler-v1']` is unchanged from before the sheet opened.

## Gotchas

- `#mExport` writes a backup file. A journey that only wants to see the version must not click it.
- The version text is the release date from the page, not the clock. Compare it to the string the page renders, not to today's date.
- The menu remembers scroll position when reopened. A first open in a fresh profile starts at the top.

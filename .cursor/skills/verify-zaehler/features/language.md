# Language

Language switches every label between Deutsch, English, Italiano, Español, and Français. The choice is stored in `localStorage` key `zaehler-lang`, not in the backup.

## Sub-features

- `lang-open` opens the language sheet from the home screen.
- `lang-en` switches the interface to English.
- `lang-persist` keeps English after a reload.

## How to get to it (user POV)

- On the home screen, choose the button named `Sprache` (`#langBtn`). Its text looks like `🌐 DE`.
- The sheet lists `Deutsch`, `English`, `Italiano`, `Español`, and `Français`.
- Choose `English`. The home button reads `New counter`.
- Reload the page. It still reads `New counter`.

## Driving it with drive.mjs

Preconditions:

- First-run sheet is already dismissed (`#obNo` is gone).
- `doctor` reports the same URL.

- **Open.** Click the button named `Sprache`. A dialog shows a button named `English`.
- **Switch.** Click `English`. `#newBtn` text is `New counter`, and `#langBtn` text contains `EN`.
- **Store.** `localStorage['zaehler-lang']` is `en`.
- **Reload.** Reload the page. `#newBtn` is still `New counter`.

## Gotchas

- The first-run sheet has its own language buttons (`#obLangs`). Choosing one there restarts the sheet in that language and does not dismiss it. This journey uses `#langBtn` after `Leer starten`.
- The harness sets `zaehler-lang` to `de` at the start of `count`. A language journey that runs in the same profile afterwards is checking a later switch, not a fresh browser.
- Closing the sheet with `Schließen` leaves the language unchanged.

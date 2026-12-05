# Count

Count lets a person create a counter and add one by tapping +1. The new total is on the tile and in `localStorage` key `zaehler-v1`.

## Sub-features

- `count-dismiss` closes the first-run sheet without taking the egg counter.
- `count-create` saves a counter named Testlauf.
- `count-plus` taps +1 and stores one entry.

## How to get to it (user POV)

- Open the site. The first-run sheet offers `Leer starten` and `Eier übernehmen`.
- Choose `Neuer Zähler` on the home screen.
- Type the name and choose `Speichern`.
- Choose the `Testlauf +1` button on the new tile.

## Driving it with drive.mjs

Preconditions:

- `doctor` reports the recorded URL and an app title.
- The profile has no `zaehler-v1` entry yet. `launch` provides that.
- The harness has set `zaehler-lang` to `de` and reloaded.

- **Dismiss first run.** Choose `Leer starten` (`#obNo`). The home screen shows `Neuer Zähler` and no tile named Testlauf.
- **Open the form.** Choose `Neuer Zähler` (`#newBtn`). A dialog shows the name field `#fName` and `Speichern` (`#fSave`).
- **Name it.** Focus `#fName` and insert `Testlauf`. The field's value is `Testlauf`.
- **Save.** Choose `Speichern`. The home screen shows a tile whose name is `Testlauf` and whose count is `0`.
- **Add one.** Choose the button named `Testlauf +1` (`.plus` on that tile). The tile count becomes `1`.
- **Confirm the store.** Read `localStorage['zaehler-v1']`. It contains one counter named Testlauf and one entry for that counter. A missing `amount` means 1.
- **Proof.** `drive.mjs count` writes `/tmp/zaehler-verify-evidence/count/storage.json`, `list.aria.txt`, and `list.png`. The snapshot names Testlauf and the count 1.

## Gotchas

- A name the app treats as a drink (`Kaffee`, `Wasser`, `Bier`) replaces +1 with Klein and Groß. `Testlauf` stays a single +1 button. If the tile has two size buttons, the journey failed and the reason is the name, not the harness.
- The +1 control has an invisible haptic switch over it. A real click in the center still counts once. Two stored entries means the click landed twice.
- Holding the tile for about half a second opens the lock menu instead of the counter. The +1 journey uses a short click on `Testlauf +1`, not on the tile body.
- Onboarding is still up if `#obNo` exists. Saving a counter behind that sheet is not the user path.

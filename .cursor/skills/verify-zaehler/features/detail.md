# Detail

Detail shows one counter: its name, the total, and the +1 button. Opening it does not add a count.

## Sub-features

- `detail-open` opens the counter from the tile body.
- `detail-back` returns to the home screen.
- `detail-plus` adds one from the detail button `#dPlus`.

## How to get to it (user POV)

- On the home screen, tap the tile body (the name and the number), not the +1 button.
- The detail screen shows the counter name in `#dName` and `Zurück` (`#backBtn`).
- Choose `+1` (`#dPlus`) to add one from here.
- Choose `Zurück` to return home.

## Driving it with drive.mjs

Preconditions:

- A counter named Testlauf already exists (see [Count](./count.md)).
- `doctor` still reports the same URL and title.

- **Open.** Click the tile body `[data-open]` inside the Testlauf tile, not `.plus`. The heading `#dName` reads `Testlauf`, and `#home` is hidden.
- **Add from detail.** Click `#dPlus`. `#sToday` becomes `1` if the counter was at 0, otherwise one higher than before the click.
- **Back.** Click `#backBtn` (`Zurück`). `#home` is visible and the Testlauf tile shows the same total as the detail screen.
- **Store.** `localStorage['zaehler-v1']` has one new entry for that click and no second counter.

## Gotchas

- Clicking `.plus` on the home tile adds one and stays on the home screen. That is [Count](./count.md), not this screen.
- A long press on the tile opens the lock menu. Use a short click.
- If the counter is a drink size counter, `#dPlus` is hidden and `#dPlusL` / `#dPlusS` are the buttons. Testlauf is not a drink, so `#dPlus` is the control.

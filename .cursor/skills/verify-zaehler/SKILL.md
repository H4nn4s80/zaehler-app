---
name: verify-zaehler
description: Drive the Zähler PWA (index.html) in a private Chrome and prove a user path. Use when a change touches counting, onboarding, the home screen, or the German labels.
---

# Verify Zähler

The app is one static page, `index.html`, plus `sw.js`. A person opens it in the browser, dismisses the first-run sheet, creates a counter, and taps +1. Counts live in `localStorage` key `zaehler-v1` on that origin. There is no build and no login.

Two runs must not share a profile or a port. `launch` refuses to start when `/tmp/zaehler-verify-run.json` already exists. Never attach to a Chrome this run did not start.

## Launch

From the repo root:

```bash
node .cursor/skills/verify-zaehler/drive.mjs launch
```

`launch` serves this repo with `python3 -m http.server` on `127.0.0.1` and a free port, then starts `google-chrome` headless with its own `--user-data-dir` and its own DevTools port. Ready means `GET /` returns the page that contains `id="newBtn"`, and the DevTools port answers. The command prints the URL.

Override the served directory with `--root /path/to/repo` when the skill files and the page under test are not in the same checkout. The page under test must be that directory's `index.html`.

Chrome is `google-chrome`, or `CHROME` when that variable is set.

## Doctor

```bash
node .cursor/skills/verify-zaehler/drive.mjs doctor
```

Doctor checks the recorded server pid and Chrome pid are alive, the recorded URL still serves `id="newBtn"`, the DevTools port still answers, and the document title is one of the five app names (`Zähler`, `Counter`, `Contatore`, `Contador`, `Compteur`). A fresh profile follows the browser language, so the title is `Counter` until the harness sets `zaehler-lang` to `de`. If any check fails, run `down`, then `launch`. Do not keep clicking.

## Drive

```bash
node .cursor/skills/verify-zaehler/drive.mjs count
```

The harness speaks Chrome DevTools: real mouse presses at the control's center, and `Input.insertText` for the name. It does not call the app's functions.

Before the first click it writes `localStorage['zaehler-lang']='de'` and reloads, so the labels match the feature map. A fresh headless Chrome would otherwise follow the machine language.

Selectors and names are in `features/`. Drive `count` first. The other feature files are the map for a later run; do not report them as verified because `count` passed.

## Evidence

`count` writes three files and leaves them in place:

- `/tmp/zaehler-verify-evidence/count/storage.json` — tile text `1` and one stored entry with amount 1
- `/tmp/zaehler-verify-evidence/count/list.aria.txt` — accessibility tree after the tap
- `/tmp/zaehler-verify-evidence/count/list.png` — screenshot after the tap

Proof is the stored entry together with the tile, not the screenshot alone. The harness does not mock `localStorage`. The service worker is the real `sw.js`; the profile is empty, so the first load is a normal install, not a fixture.

## Cleanup

```bash
node .cursor/skills/verify-zaehler/drive.mjs down
```

`down` sends `SIGTERM` to the server pid and the Chrome pid recorded in `/tmp/zaehler-verify-run.json`, then `SIGKILL` if they are still alive, and deletes that run's user-data directory and the run file. It does not delete `/tmp/zaehler-verify-evidence`. After `down`, those three files must still be there.

## Helpers

`drive.mjs` is the only helper. The commands above are the whole interface: `launch`, `doctor`, `count`, `down`.

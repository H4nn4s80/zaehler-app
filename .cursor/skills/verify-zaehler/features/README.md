# Zähler verification map

This directory is the maintained source for verifying the Zähler PWA. Read it before driving the app, then use the matching feature file.

## Baseline preconditions

- `node .cursor/skills/verify-zaehler/drive.mjs launch` from the repo root, and `doctor` reports the recorded URL and one of the five app titles.
- The Chrome profile starts empty. `localStorage` has no `zaehler-v1` until the journey writes it.
- The harness sets `zaehler-lang` to `de` and reloads before the first click. Labels below are the German ones.
- Never drive a Chrome or a port that this launch did not start.

## Driving conventions

- Start from the empty profile unless the feature says otherwise.
- Prefer the accessible name. The ids in each file are the stable handles the harness clicks.
- `drive.mjs count` is the scripted journey for [Count](./count.md). The other files are driven by the same Chrome session only when a run says so.

## Proof and skip reporting

- Capture the tap and the stored counter, not only the final picture.
- UI proof is the accessibility snapshot and the screenshot under `/tmp/zaehler-verify-evidence/`.
- A path that does not run is not verified. Say which command was missing and why.

## Features

- [Count](./count.md) creates a counter named Testlauf and taps +1.
- [Detail](./detail.md) opens a counter from its tile.
- [Language](./language.md) switches the interface language.
- [Data menu](./data-menu.md) opens the data sheet from the home screen.

# Project handbook generator

Builds `docs/Motown-Handbook.pdf` from the code, so the API, model and file tables stay accurate.

```bash
node docs/handbook/inventory.cjs && node docs/handbook/files.cjs && python3 docs/handbook/build.py
```

Needs Node, Python 3 with `pypdf`, Playwright's Chromium, and the Inter font.
Screenshots: see `screens/README.md`.
Hand-written chapters (flows, debugging, deployment, maintenance) live in `build.py`: update them when behaviour changes.

# Metscco Petty Cash

Petty cash management demo for Metscco Heavy Steel Industries: budgets, fuel control, approvals, Arabic/English.

## Run
Open `index.html` (single file, no server needed) or publish with GitHub Pages.

## GitHub Pages
Settings → Pages → Deploy from a branch → `main` / root. The site appears at `https://<user>.github.io/<repo>/`.

## Rebuild from source
`cd app && python3 build.py` → writes `app/dist/index.html`; copy it to the repo root as `index.html`.

## Demo accounts (@metscco.com)
admin / Admin@2026 · gm / Gm@2026 · omar / Employee@2026 (also hamad, yousef)

## Limits of this demo
Data and login live in the browser only (localStorage). Automatic receipt reading needs Claude's runtime and is
not available on GitHub Pages: receipts are filled in manually there. Production needs a backend (see `docs/`, `db/`).

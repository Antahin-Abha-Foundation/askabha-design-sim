# AskAbha bot simulator (auto-built from Penpot)

The Penpot design files are the source. A GitHub Action reads the Play page of each group file,
turns every phone board into a chat screen, and publishes the simulator to GitHub Pages.

| Part | File |
|---|---|
| Settings (Penpot file and page ids) | `sim.config.json` |
| Converter (Penpot API -> `site/data.json`) | `scripts/penpot_to_sim.mjs` |
| Simulator page | `site/index.html` |
| Sync job (every 15 min, on push, or "Run workflow") | `.github/workflows/sync.yml` |

## Rules for designers in Penpot
- Page name must stay `1 · Play (every tap works)`.
- A phone board has a child board `Chat`. Inside it, the names tell the type:
  `Note`, `Teacher message`, `Typing indicator`, `AskAbha message`, `Form message`, `Carousel (…)`, `Swipe tag`, `Button: …`, `Say Hi`.
- A card is a board named `Card: <title>`. Its buttons are boards with a click interaction.
- Links are normal Penpot prototype interactions (Navigate to, Open overlay, Close overlay, After delay).
- Overlays: rows named `Row: …` = list; boards named `Field: …` = form; a `Cards` board = all cards.
- The list overlay titled "Type a word or /" holds the typed words and "/" commands.
- Flows on the page become the flow picker (the "Team demo" flow is hidden).

## Secret
`PENPOT_TOKEN`: a Penpot personal access token (Penpot -> Your account -> Integrations -> Access tokens).
Add it only in GitHub: Settings -> Secrets and variables -> Actions. Never paste it in chat or in a file.

## Run locally (no token)
`node scripts/penpot_to_sim.mjs --snap <dir>` reads `<dir>/A.json` and `<dir>/B.json` (page objects) instead of the API.

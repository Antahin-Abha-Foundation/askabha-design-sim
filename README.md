# AskAbha bot simulator (auto-built from Penpot)

The Penpot design files are the source. A GitHub Action reads the Play page of each group file,
turns every phone board into a chat screen, and publishes the simulator to GitHub Pages.

| Part | File |
|---|---|
| Settings (team, page name match, labels, comments web app URL) | `sim.config.json` |
| Converter: scans ALL projects of the team, every page whose name has "Play" and 3+ phone boards -> `site/sims/` | `scripts/penpot_to_sim.mjs` |
| Simulator page | `site/index.html` |
| Sync job (every 15 min, on push, or "Run workflow") | `.github/workflows/sync.yml` |
| Four designs side by side (V2, V3, V4_1, V4_2): every page of a Penpot file whose top boards carry plugin data id `Tnn-kk` (one board per step, 4 phones each). Shown in compare mode of the same page; `/compare/` opens it. | `scripts/penpot_to_sim.mjs` (`convertCompare`) |

## Rules for designers in Penpot
- Page name must stay `1 · Play (every tap works)`.
- A phone board has a child board `Chat`. Inside it, the names tell the type:
  `Note`, `Teacher message`, `Typing indicator`, `AskAbha message`, `Form message`, `Carousel (…)`, `Swipe tag`, `Button: …`, `Say Hi`.
- A card is a board named `Card: <title>`. Its buttons are boards with a click interaction.
- Links are normal Penpot prototype interactions (Navigate to, Open overlay, Close overlay, After delay).
- Overlays: rows named `Row: …` = list; boards named `Field: …` = form; a `Cards` board = all cards.
- The list overlay titled "Type a word or /" holds the typed words and "/" commands.
- Flows on the page become the flow picker (the "Team demo" flow is hidden).

## Compare walkthrough (4 designs)
- Built with the Penpot builder in the project files (design/penpot_compare/). Each step board: `Header band`, 4 `Phone · <design>` boards, `Nav · Back / Restart / Next`.
- The next tap in each phone has plugin data `tap=1` (orange outline). Click it or Next tap.
- The 4 phones are `site/compare/engine.html` (the 4-design simulator script, embed mode): all cards, all elements, every tap works, and a tap in one phone makes the other phones follow. The next tap has an orange outline. Penpot gives the task list, the steps, "Edit in Penpot", "Comment in Penpot" and the comments for each step. Keep the task titles the same in Penpot and in the script.
- One share link per file covers all task pages, so "Comment in Penpot" opens the exact step board.
- Test a branch without deploy: Actions -> Sync -> Run workflow -> dry_run.

## End-user demo (V4_1 and V4_2, one link)

`site/demo/index.html` is the end-user demo: 31 tasks, English and Bengali, and a switch between V4_1 (lists) and V4_2 (cards). It is one static file; the Penpot sync does not change it.

Link: https://antahin-abha-foundation.github.io/askabha-design-sim/demo/

Happy path (default): 14 tasks in 6 groups. The "All cases (31)" switch shows all 31 tasks. Next follows the controlled steps in both modes; every tap and typed word works in both.

During one visit the demo remembers what the user does: the language picked in the chat, the details given in the form, saved and recent activities. They carry on to the next task. A page reload clears them (the link settings stay).

Content: Maths and EVS pedagogy files; English from the English Curriculum Structure file (Class 1–5, 212 learning outcomes; Bengali topic names are a draft).

Settings in the link: `?v=V4_1|V4_2&lang=en|bn&all=1&task=<task id>` (the page writes them when you change the switch, language or task, so a copied link opens the same view).

## Secret
`PENPOT_TOKEN`: a Penpot personal access token (Penpot -> Your account -> Integrations -> Access tokens).
Add it only in GitHub: Settings -> Secrets and variables -> Actions. Never paste it in chat or in a file.

## Run locally (no token)
`node scripts/penpot_to_sim.mjs --snap <dir>` reads `<dir>/A.json` and `<dir>/B.json` (page objects) instead of the API.

## Comments (straight in Penpot, nothing in the middle)
- "Comment in Penpot" opens the Penpot view of the exact board in comments mode, through a share link
  (the sync creates one per file: anyone can view, any Penpot user can comment; remove it in Penpot with "Destroy link").
- Reviewers need a free Penpot account.
- The sync copies the Penpot comments of each board back to the page (read-only). Turn off with `showComments: false`.

## New projects
Any Penpot file in the team with a page named "… Play …" that holds 3+ phone boards appears in the Project picker at the next sync.

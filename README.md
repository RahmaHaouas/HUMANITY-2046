# HUMANITY 2046 — The Living Museum of Humanity

An immersive 3D museum of forty years of human progress (2006 – 2046): one explorer avatar who ages
with the timeline, six thematic worlds, and a holographic timeline covering every year.

## Run it

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

Mnémo's archive server (optional: without it Mnémo answers from the records in the browser):

```bash
cd backend
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt      # macOS/Linux: .venv/bin/pip
.venv/Scripts/python -m uvicorn app.main:app --port 8000
```

The dev server forwards `/api` to port 8000. The first start downloads a small embedding model
(about 80 MB) for the ChromaDB index; until it is ready, search uses keywords only.

To let Mnémo phrase answers with a language model, copy `backend/.env.example` to `backend/.env` and
fill in **one** key (Gemini or Anthropic). Without a key Mnémo still answers, quoting the records
directly. The key stays on your machine; `.env` is ignored by git.

Other scripts (from `frontend/`):

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript check |
| `npm run build` | Type check + production build in `frontend/dist` |
| `node tests/smoke.mjs [url] [outDir]` | End-to-end journey test in your local Chrome/Edge (dev server must be running); saves screenshots |
| `node tests/portraits.mjs [url] [outDir]` | Front portraits of the avatar at several years and outfits |
| `backend/.venv/Scripts/python backend/tests/test_api.py` | Backend tests (fake language model, no key or network needed) |

## Controls

`W A S D` move · mouse look (click the scene to capture the mouse) · `Shift` run · `Space` jump ·
`E` interact · `Esc` menu / close a panel · mouse wheel camera distance · `Tab` reaches every button.
The timeline is a keyboard radio group: `←/→` one year, `PageUp/PageDown` five years, `Home/End`.

## Data and honesty rules

| File | Content |
|---|---|
| `data/humanity2046_dataset_v1.json` / `.csv` | Seed dataset, 60 historical records (read as-is, never modified) |
| `data/future_scenarios.json` | 30 imagined records for 2027 – 2046, every one marked `future_scenario` or `fiction` |
| `data/relations.json` | Curation layer: related records and withheld records |

* All 60 seed records are `review_required`, so they are labelled **HISTORY · PENDING CURATOR REVIEW**.
  The **VERIFIED HISTORY** label appears only when a record's `validation_status` is `approved`.
* Future records are labelled **FUTURE SCENARIO** (extrapolation of a documented trend) or
  **FICTIONAL INNOVATION** (invented). They show which real records they extrapolate from, never a source.
* The data loader refuses any record that claims to be `historical` after 2026.
* `AI-010` is withheld (the dataset author flagged it as too broad).
* Years without a record say so and offer the nearest year with exhibitions.
* No images are shown yet: only media with a recorded creator, licence and attribution will be.

## Architecture (`frontend/src`)

| Folder | Responsibility |
|---|---|
| `core/` | `Engine` (renderer, bloom, quality modes), `Input`, `Store` (state + local persistence), `AmbientAudio` (synthesised, no files) |
| `avatar/` | `Avatar` (procedural rigged character, outfits, animation), `AvatarEvolutionManager` (year → age → appearance), `PlayerController`, `ThirdPersonCamera` |
| `world/` | `Hall`, `WorldRoom` (one class for all six worlds), `exhibitModels` (holograms, centrepieces), `EnvironmentManager` (load / dispose one place at a time), `ThemeManager`, `Collision` |
| `data/` | `DataService` (load, normalise, filter by theme and year), theme definitions, types |
| `ui/` | HUD, timeline, year panel and compare view, exhibit panel, menu, settings, modal manager |
| `mnemo/` | `MnemoController` (behaviour, context awareness, when to stay silent), `MnemoBrain` (commands, backend client, offline answers), `MnemoTools` (validated tool calls), `MnemoUI` (dock, subtitles, chat), `MnemoModel` (3D owl), `Speech` (Web Speech API), `i18n` |
| `game/` | `QuizEngine` (questions generated from records), `Progression` (doors, credits, Free Visit) |

Backend (`backend/app`): `data` (same files and labels as the frontend), `retrieval` (BM25 + ChromaDB,
fused by reciprocal rank), `llm` (Gemini / Anthropic, JSON answers), `mnemo` (answers, citations,
server-side validation of every proposed action), `main` (FastAPI routes under `/api`).

## Mnémo

* Ask by typing (🦉 button or menu) or by voice. The microphone opens **only** when you press 🎤.
* Subtitles are always shown. 🔊 mutes the voice; 🌙 discreet mode stops all unsolicited remarks.
* Commands (English or French): "take me to space", "go to 2016", "open the timeline", "next exhibition",
  "explain this", "quiz me", "mute", "show Jennifer Doudna"…
* Answers cite the records they come from, with their label. When the archives do not cover a
  question, Mnémo says so instead of guessing. Answers about 2027 – 2046 say they are imagined.
* The language model, when configured, can only *propose* the tools listed above; the server and the
  browser both validate them, and travel is offered, not forced.

## Doors, credits and Free Visit

* The first world is open. After leaving a world, entering a new one asks one question about the
  world you just left. Questions are generated from the records (year, people, which exhibition,
  documented history or imagined scenario).
* Correct: +1 credit, the door opens. Wrong: the explanation and the exhibition, then another question
  or spend 1 credit. With no credits: two-choice questions, and the door opens after two misses.
* **FREE VISIT** (HUD button) opens every door with no questions. Progress is kept in this browser.

## Status

Done: core experience (hall, avatar, third-person movement, collisions, six worlds, timeline for every
year, exhibitions with sources and labels), avatar ageing and theme outfits, settings (text size, high
contrast, reduced motion, light 3D mode), list view without 3D, Mnémo (chat, voice, RAG backend,
validated tool calls, context awareness, EN/FR), doors, quizzes, credits and Free Visit.

Tests: 56 end-to-end checks (`tests/smoke.mjs`), 13 backend tests.

Next: the Truth Detector, the Innovation Workshop (DocAgent) and its temporary exhibition room, touch
controls and a full accessibility pass.

Known limitations:

* Mnémo and the avatar are built in code from simple shapes; no Blender models were provided. The
  avatar's joint hierarchy follows a standard humanoid rig so a GLB can replace the meshes later.
* "Scientific explanation" is empty for every record: the dataset has none, and the museum does not
  invent them.
* Records are in English. With Mnémo in French, its own sentences are French but quoted record text
  stays English.
* Voice uses the browser's Web Speech API. In Chrome, speech recognition is processed by Google's
  servers; Firefox has no speech recognition (typing still works). Voice quality depends on the
  voices installed on the computer.
* Without an API key there is no generative AI: Mnémo answers by quoting records.
* Quiz questions are built from records that are still pending curator review.

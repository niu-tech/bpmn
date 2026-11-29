# bpmn — modeler, viewer with simulation, and BPMN tutor

*[Leia em português](README.md)*

**Live:** <https://niu-tech.github.io/bpmn/> — modeler at `/`, viewer with simulation at
`/viewer.html`. Temporary URL until there is a domain.

**Static** front end: no backend and no database. Everything runs in the browser.

| Page | What it is | Webpack entry |
|---|---|---|
| `/` | bpmn-js modeler (editing, autosave, token simulation) | `src/app.js` → `dist/bundle.js` |
| `/viewer.html` | Viewer + batch simulation with a heatmap | `src/viewer.js` → `dist/viewer.js` |

On top of both pages there is a **BPMN tutor** you talk to by voice or text (`src/assistant/**`),
connected to Gemini Live. It has no key of its own: **each visitor brings their own**.

## Run locally

```bash
npm ci
npm run dev      # http://localhost:8080  (modeler) and /viewer.html
npm test         # 300 assertions, no network and no credentials
npm run build    # bundles in dist/

# Drive the page in a real browser, with nobody watching (headless + CDP):
node tools/drive-page.mjs http://127.0.0.1:8080/ --passo "return document.title" --shot artifacts/ui/a.png
# Real voice in an automated test (technique brought over from CopilotSpeaker): SAPI pt-BR generates
# the WAV, and Chromium uses it AS the microphone - the whole path runs, only the source is synthetic.
powershell -ExecutionPolicy Bypass -File tools/make-voice-fixtures.ps1
node tools/drive-assistant.mjs --mic artifacts/voz/gateway.wav

# Read the tab that is ALREADY open in the browser (read-only; requires --remote-debugging-port=9222)
node tools/attach-edge.mjs

# AUTONOMOUS BATTERY: opens the browser, drives it, checks and gives a verdict. 17 scenarios, zero
# human intervention. Nine run with a STUBBED socket (real protocol frames, no key); the eight
# LIVE ones only run when there is a .env with GEMINI_API_KEY, and they talk to the real Gemini -
# among them gates F2 to F5 and the tool gate in voice.
# Every step that returns a verdict counts toward the result - not just the last one (fixed 2026-11-13).
# The answer is matched to the QUESTION by turn number, and an error notice from the app itself
# ("the quota on your key ran out") stops the wait instead of becoming an empty answer.
npm run bateria                              # against the local build served on :8126
node tools/battery.mjs https://niu-tech.github.io/bpmn/
node tools/battery.mjs --ver                 # VISIBLE window, to follow along
```

## ⚠ If you are going to deploy — read this first

**The runbook is [`deploy/README.md`](deploy/README.md)** (in Portuguese). The essentials:

1. **Push does NOT deploy.** CI runs on push and PR (tests, image build, smoke test, credential
   scan). Deploying is an explicit act: Actions → *CI-CD Pipeline* → *Run workflow* →
   `deploy: true`, with the `production` environment.
2. **There is no application secret to configure.** The site is BYOK: the key belongs to the
   visitor, lives only in their tab's memory and is not shared between visitors. If someone asks
   for "the project's Gemini key", the answer is that it does not exist — and it should not start
   to exist. The only pipeline secrets are the ones for **SSH access to the VPS** (see the runbook).
3. **It works under any path.** Since 2026-11-11 the pages reference assets by **relative** path,
   so the site works the same at the root of a domain (`example.com/`) and under a suffix
   (`example.com/bpmn/`, `org.github.io/bpmn/`). No dedicated subdomain is required.
4. **Everything in `diagrams/` is public at the URL**, including `simulations/*.sim.json`.

### Which file is which

| File | Purpose |
|---|---|
| `Dockerfile` | webpack build (`--mode production`) + nginx serving the result |
| `docker-compose.yml` | **this is the one**: runs the container on `127.0.0.1:${BPMN_PORT:-8880}` |
| `deploy/nginx.conf` | nginx **inside** the container |
| `deploy/host-vhost.conf` | reference vhost for the **host's** nginx (TLS); applied by hand |
| `.github/workflows/pipeline.yml` | CI on push/PR; deploy only by hand |
| `docker-composer.yaml` | ⚠ **not part of this project** — starts Camunda on 8080, nothing uses it. Ignore |
| `compose.txt` | ⚠ same, a leftover |

## Structure

```
src/app.js            modeler
src/viewer.js         viewer + simulation
src/batchsim/**       batch simulation engine  (tests in __tests__/)
src/assistant/**      BPMN tutor: live/ (Gemini protocol), ui/, session, credential,
                      diagnostics.js (session log, behind the "Copy diagnostics" button)
tools/drive-*.mjs     headless page driver: clicks, reads the DOM, takes screenshots, no dependencies
tools/attach-edge.mjs reads the tab already open in the owner's browser (CDP, read-only)
tools/make-voice-fixtures.ps1  pt-BR WAVs (SAPI) used AS the microphone in tests
spike/**              transport proof harness, dev-only — NOT part of the bundle
openspec/project.md   the constitution: principles that apply to every change
openspec/open-items.md  what is still open, honestly (owner gates, measurements, debts)
openspec/changes/**   one folder per change: proposal, design, specs/<capability>, tasks
deploy/**             deployment runbook and configuration
```

`spike/` and `openspec/` stay **out** of the image (`.dockerignore` + selective `COPY` in the
`Dockerfile`), and a test guards that `src/` never depends on `spike/`.

## Status

The tutor is implemented, signed off and **proven against the real Gemini at the public URL**
(2026-11-12): text and voice conversations, inside the automated battery, with no human step.
The only variant without a measurement is a human voice on a physical microphone — the test uses
synthetic pt-BR speech entering through the real microphone path.

Release verdict item by item:
[`release-checklist.md`](openspec/changes/add-bpmn-public-live-assistant-mvp/release-checklist.md).

Where it lives: **`niu-tech/bpmn`**, public, default branch `main`.

Two addresses, for different purposes:

| Address | How it ships | Purpose |
|---|---|---|
| **`https://niu-tech.github.io/bpmn/`** — live since 2026-11-11 | **on every push to `main`** (`pages` job) | temporary URL: share with the advisor and students until there is a domain |
| own domain on the VPS | only *Run workflow* with `deploy: true` | production; DevOps configuration |

The Pages preview does **not** touch the VPS, and the production deploy is still an explicit act.
What is missing for production is in [`deploy/README.md`](deploy/README.md) — it is the DevOps
handoff.

The repository has been **public** since 2026-11-11: that is what GitHub Pages requires on the
organization's plan, and the site is public anyway. This does **not** expose any secret — the
product is BYOK (the key belongs to the visitor and lives only in their tab's memory) and CI scans
the served files for credentials on every push.

## Origin

Based on [`flavioluizseixas/bpmn`](https://github.com/flavioluizseixas/bpmn); the batch simulation
and the tutor were added in this fork. The history keeps the original commits.

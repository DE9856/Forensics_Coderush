# Project memory
Shared memory for this folder. Before editing anything in `.project-memory/`, read `.project-memory/RULES.md`.
Asked about the project's past? If the answer isn't below or in a topic file, search `.project-memory/history/` for the key words before saying it isn't recorded.

## Overview
Hackathon demo (Code Rush): EPR-Forensics flags fake plastic-recycling certificates with 6 physics/data checks on simulated data. Python stdlib server `server.py` + vanilla JS UI in `web/`; checks in `checks.py`; live state in `hub.py`. Run: `python server.py` → http://127.0.0.1:8600. Background: `HANDOFF_EPR_Forensics_Demo.md`.

## Current work
- Goal: shortlisted for round 2 (team SKY-FLYERS). Build 3 features, one per person, each on its own branch, PRs into `master`
- Plan: `.project-memory/PLAN.md` (step 3: Balaji builds the evidence ledger, `handoff/ledger.md`, branch `feature/ledger`). Team rules: `handoff/README.md`; briefs: `judge-mode.md`, `alerts-n8n.md`, `ledger.md`
- Done: ideathon deck + script; shared scaffold on `master`: `hub.py` (live dataset, `rebuild()`, `@route`, `@on("recycler_flagged")`), `bundle.py`, auto-loaded `features/*.py`, page + CSS stubs, nav entries; judge mode merged (PR #1, `features/judge.py`, `#/judge`); alerts merged (PR #2: `features/alerts.py`, `#/alerts`, `n8n/`; email + Telegram verified live); QR merged (PR #3, Android tested); integrated demo rehearsed on master; map.js NaN-on-leave fixed; roles merged (PR #4: sign-up/sign-in as Monitor/Plant/Company, alerts by role, private Telegram via Connect Telegram, no group chat, `.env` loader; verified live); demo-proofing merged (PR #5: `#/preflight` checks + demo accounts, `#/inbox` offline fallback; verified live); polish merged (PR #6: Judge mode shows who was alerted, phone top bar, ranking bar scale, API 404/errors; verified live); ledger merged (PR #7, Balaji; verified); review fixes merged (PR #8: Judge-mode deadlock, re-invent alert)
- In progress: on a feature branch, progress lives in the **Status** section of that branch's brief, not here
- Next: see PLAN.md: ledger (Balaji), ledger head in alerts (Deepesh), deck + demo script (team, 2026-12-12 morning), full rehearsal
- Blockers / open questions: slide 9 blue edges + "Secure REST API" edge (decide in deck session); final-round rubric; where n8n runs (Cloud vs local)
- Updated: 2026-12-11, Claude (Deepesh)

## Rules & gotchas
- Run everything: Docker Desktop open → `docker start -a n8n` (terminal 1) → `python server.py` (terminal 2; reads git-ignored `.env`: N8N_WEBHOOK_URL, TELEGRAM_BOT_TOKEN, optional ALERT_REGULATOR_EMAIL). Accounts live in git-ignored `state/accounts.json`; demo password `password`.
- On Windows, run `checks.py` with PYTHONIOENCODING=utf-8 or it crashes printing →.
- On a `feature/*` branch: don't edit this file (3-way conflicts); edit only your own files (ownership table in `handoff/README.md`).
- Features never edit `server.py`: register endpoints with `hub.route`, mutate via `copy_data()` + `rebuild()`; never write `data/*.csv`.

## Topics
- `PLAN.md`: the build plan; read before starting or finishing a step.
- `history/`: what happened and why, one file per day; `history/SUMMARY.md` is one line per month. Search it, don't read it all (see RULES.md).

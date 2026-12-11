# Project memory
Shared memory for this folder. Before editing anything in `.project-memory/`, read `.project-memory/RULES.md`.
Asked about the project's past? If the answer isn't below or in a topic file, search `.project-memory/history/` for the key words before saying it isn't recorded.

## Overview
Hackathon demo (Code Rush): EPR-Forensics flags fake plastic-recycling certificates with 6 physics/data checks on simulated data. Python stdlib server `server.py` + vanilla JS UI in `web/`; checks in `checks.py`; live state in `hub.py`. Run: `python server.py` → http://127.0.0.1:8600. Background: `HANDOFF_EPR_Forensics_Demo.md`.

## Current work
- Goal: shortlisted for round 2 (team SKY-FLYERS). Build 3 features, one per person, each on its own branch, PRs into `master`
- Plan: `handoff/README.md` (team rules) + one brief each: `handoff/judge-mode.md` (Aravindh, `feature/judge-mode`), `handoff/qr-scan.md` (Balaji, `feature/qr-scan`), `handoff/alerts-n8n.md` (Deepesh, `feature/alerts-n8n`)
- Done: ideathon deck + script; shared scaffold on `master`: `hub.py` (live dataset, `rebuild()`, `@route`, `@on("recycler_flagged")`), `bundle.py`, auto-loaded `features/*.py`, page + CSS stubs, nav entries; judge mode merged (PR #1, `features/judge.py`, `#/judge`); alerts merged (PR #2: `features/alerts.py`, `#/alerts`, `n8n/`; email + Telegram verified live); QR merged (PR #3, Android tested); integrated demo rehearsed on master; map.js NaN-on-leave fixed
- In progress: on a feature branch, progress lives in the **Status** section of that branch's brief, not here
- Next: 1. iPhone Safari QR test together; rehearse the demo live with real n8n 2. alerts v2 role sign-in (plan in `handoff/alerts-n8n.md` Status)
- Blockers / open questions: iPhone Safari QR test; slide 9 blue edges for working features; final-round rubric; where n8n runs (Cloud vs local)
- Updated: 2026-12-11, Claude (Deepesh)

## Rules & gotchas
- On Windows, run `checks.py` with PYTHONIOENCODING=utf-8 or it crashes printing →.
- On a `feature/*` branch: don't edit this file (3-way conflicts); edit only your own files (ownership table in `handoff/README.md`).
- Features never edit `server.py`: register endpoints with `hub.route`, mutate via `copy_data()` + `rebuild()`; never write `data/*.csv`.

## Topics
- `history/`: what happened and why, one file per day; `history/SUMMARY.md` is one line per month. Search it, don't read it all (see RULES.md).

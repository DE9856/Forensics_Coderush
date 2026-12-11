# Project memory
Shared memory for this folder. Before editing anything in `.project-memory/`, read `.project-memory/RULES.md`.
Asked about the project's past? If the answer isn't below or in a topic file, search `.project-memory/history/` for the key words before saying it isn't recorded.

## Overview
Hackathon demo (Code Rush): EPR-Forensics flags fake plastic-recycling certificates with 6 physics/data checks on simulated data. Python stdlib server `server.py` + vanilla JS UI in `web/`; checks in `checks.py`. Run: `python server.py` → http://127.0.0.1:8600. Background: `HANDOFF_EPR_Forensics_Demo.md`.

## Current work
- Goal: ideathon-round pitch (team SKY-FLYERS: Aravindh, Balaji, Deepesh), then build 3 features in the hackathon
- Plan: none
- Done: demo script; 15-slide deck (8 = risk score, 11 = hackathon plan, 15 = appendix), presenter-tagged notes; `PRESENTATION_SCRIPT.md` (~10.5 min); demo via `python server.py`
- In progress: slide 11 (screenshots, moved by user) header + notes and slide 10 notes: re-run scratchpad `fix_order.py` on the user's latest deck once it is closed in PowerPoint
- Next: 1. hackathon: judge-becomes-fraudster (`POST /api/recycler`, re-run `checks.run_all`), real QR scan page, email & SMS alerts on crossing score 30 — one member each
- Blockers / open questions: which rubric scores today's round (if functionality/demo counts, do a 60 s live demo on slide 10); who owns which feature; SMS provider
- Updated: 2026-12-11, Claude

## Rules & gotchas
- On Windows, run `checks.py` with PYTHONIOENCODING=utf-8 or it crashes printing →.

## Topics
- `history/`: what happened and why, one file per day; `history/SUMMARY.md` is one line per month. Search it, don't read it all (see RULES.md).

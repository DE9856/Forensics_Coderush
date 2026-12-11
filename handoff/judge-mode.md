# Judge becomes the fraudster (owner: Aravindh, branch `feature/judge-mode`)

**For Aravindh's Claude:** read [`README.md`](README.md) in this folder first: the run commands, `hub.py`, file ownership and git rules are there. Then build this.

## Goal

A judge invents a recycler on a form, and **the real six checks in `checks.py` score it live**: no hardcoding, no special cases. The point we're proving: *"you can't fool it; we didn't pre-script the answer"*. It must work when the judge types numbers we didn't anticipate.

## Your files

- `features/judge.py`: backend (stub exists)
- `web/js/pages/judge.js`: the page at `#/judge` (stub exists, already in the sidebar under *Live verification*)
- `web/css/judge.css`: your styles (already linked); prefix classes with `jm-`

## Backend: `POST /api/recycler`

Accept a compact description, generate realistic rows from it, append them to a copy of the dataset, and call `hub.rebuild()`.

Suggested request body (you can change it; it's your contract with your own page):

```json
{
  "name": "Shady Plastics", "state": "Karnataka", "city": "Bengaluru",
  "sanctioned_load_kw": 150,
  "monthly_claim_t": 900,                 // or "claims": {"2025-04": 300, ...} for all 12 months
  "trucks_per_month": 12, "avg_truck_t": 20,
  "truck_origin": "Mumbai", "truck_hours": 3,     // the travel time; distance comes from the coordinates
  "sell_to": [{"to": "B05", "share": 1.0}],       // certificate transfers out; "R12" etc. for recyclers
  "march_rush": 0.0,                      // share of transfers dated 15–31 Mar 2026
  "notify_email": "judge@example.com"     // optional, passed to alerts
}
```

What each check reads, so every field above actually moves the score:

| Check (points) | Rows it reads | How to trigger it |
|---|---|---|
| Physics (60) | `recyclers.sanctioned_load_kw`, `certificates.tonnes_claimed` | claim more than `kW × 720 / 515` t/month (150 kW → 210 t/month) |
| Mass balance (50) | `eway_bills.tonnes` in, `certificates` out | certified total > 0.95 × trucked-in total |
| Logistics (40) | `eway_bills` origin lat/lon → recycler lat/lon, dispatch/arrival times | any trip faster than 80 km/h |
| Benford (15) | `eway_bills.tonnes` | needs **≥ 50 bills**, with invented-looking weights (for example, all between 40 and 60) |
| Circular (40) | `transfers` between recyclers | a cycle: new → R12 → new (you create both transfers) |
| Deadline (10) | `transfers` out, by date | more than 20 % of outgoing tonnes dated 2026-03-15 to 2026-03-31 |

Row formats (see `data/*.csv`; match the column names and dtypes exactly):
- `recyclers`: `recycler_id, name, state, lat, lon, sanctioned_load_kw, registered_capacity_tpa`. Use the next free id (`R16`, `R17`, …). Lat/lon must fall inside India: the map draws it.
- `certificates`: **one row per month for all 12 months** `2025-04` … `2026-03`. A recycler with no certificate rows produces NaN in the physics check.
- `eway_bills`: `bill_id` (continue `EWB0xxxx`), origin city plus its `origin_lat`/`origin_lon`, and `dispatch_time`/`arrival_time` as **pandas Timestamps** (`load_data()` converts the CSV strings; your appended rows must match). Use the 9 existing origin cities with their coordinates (from `d["eway_bills"]`), so the map shows the routes.
- `transfers`: `transfer_id` (`T0xxxx`), `from_id, to_id, tonnes, date` (Timestamp). Brands are `B01`–`B06`.
- Validate input and return `(400, {"error": ...})` with a readable message.
- Return the new recycler's entry from `hub.STATE["bundle"]["recyclers"]` (score, band, reasons with plain-English text, rank), so the page can show the verdict without a second request.
- Also add `DELETE /api/recycler?id=R16` (remove a judge-made recycler; refuse R01–R15) and use the shared `POST /api/reset` to clear everything.
- Pass `context={"notify_email": ..., "source": "judge"}` to `rebuild()`. Deepesh's alerts read it.

## Frontend: `#/judge`

- The form uses plain-language labels with units ("Electricity connection (kW)", "Certificates claimed per month (tonnes)", "Truck trip: from Mumbai, hours on the road"). Show live hints as the judge types, such as "a 150 kW plant can process at most 210 t/month".
- Add **presets** so a judge doesn't start from a blank form: *Honest plant* (should score Low), *Greedy overclaimer* (physics + mass balance), *Teleporting trucks* (logistics), *Certificate ring* (circular with R12/R13). Check each preset lands where its name says.
- The result panel shows the score, band and each red flag's reason, all from the response. Add a link to `#/report/R16` (the existing recycler report page) and to `#/ranking`, where the new recycler should now appear ranked among the 15.
- Call `await loadData()` (from `core.js`) after a successful POST, so the other pages see the new recycler.
- Visual style: match the existing pages (`page-head`, `h-page`, `lede`, `panel` classes; see `physics.js` for a similar interactive page).

## Done when

- [x] Each preset produces the expected band; a hand-typed honest plant scores Low.
- [x] The new recycler appears correctly on Ranking, Report (`#/report/R16`), Map and Network, with no JS console errors. Fix any page that assumes exactly 15 recyclers (shared files: see the README rules).
- [x] `GET /api/audit?r=R16` returns its audit notice.
- [x] Bad input (negative kW, a missing field, an unknown city) shows a clear error and doesn't break the server.
- [x] Reset brings the app back to the original 15 recyclers.
- [x] Crossing 30 fires `recycler_flagged` with your context (check with a temporary `@on` print, or with Deepesh's alerts once merged).

## Status

_Aravindh's Claude: keep this section current (what works, what's next, any blocker). It replaces `MEMORY.md` updates on this branch._

- **Backend done** (`features/judge.py`): `POST /api/recycler` and `DELETE /api/recycler?id=R16` work over HTTP. Inputs are validated with readable 400s. Rows match the CSV formats; RNG is seeded from the input, so the same form always scores the same.
  - Tested in-process + curl: honest → LOW 0; overclaimer → CRITICAL 100 (physics + mass balance); teleporting trucks → HIGH 40 (logistics); ring with R12/R13 → HIGH 40 (circular); "Shady Plastics" with everything → CRITICAL 100 (all six). `GET /api/audit?r=R16` works; delete and `POST /api/reset` restore the original 15 with unchanged scores; `recycler_flagged` fires with `{"notify_email", "source": "judge", "recycler_id"}`.
  - Ring return transfers keep R12/R13's own March-rush share, so the original 15 scores never move.
- **Frontend done** (`web/js/pages/judge.js`, `web/css/judge.css`): plain-language form in 5 sections, live preview of all six checks (kW limit, trucked-in vs claimed, implied km/h, Benford, ring, March share), 5 presets (the 4 in the brief + "Shady Plastics" from the demo script), result panel with score/band/rank and each check's points + reason, links to `#/report/<id>`, ranking, map, network; list of invented recyclers with Remove. Calls `loadData()` after POST and DELETE.
  - Tested in headless Edge through the real UI: every preset lands in its band (Low 0 / Critical 100 / High 40 / High 40 / Critical 100); a hand-typed honest plant scores Low; R16–R20 render on Ranking, Report, Map, Network, Brand, Physics, Meter with no new console errors; server errors show in the form.
  - Pre-existing, not ours: the Network page logs 4 `<line> y1/y2 NaN` errors from `charts.js`/`network.js` even on the original 15 (on `master` too).
- No shared files changed.
- **Next: open the PR** `feature/judge-mode` → `master` (title: "Judge mode: invent a recycler, scored live by the six checks"). GitHub CLI isn't installed on Aravindh's laptop yet: `winget install --id GitHub.cli -e`, restart the terminal, `gh auth login`, then `gh pr create --base master`. Or open it on GitHub: https://github.com/DE9856/Forensics_Coderush/compare/master...feature/judge-mode?expand=1
- Updated: 2026-12-11, Claude

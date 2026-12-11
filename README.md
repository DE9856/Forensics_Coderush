# EPR-Forensics: hackathon demo

Catches fake plastic-recycling (EPR) certificates using physics and data forensics.
**All data is simulated**; recycler and brand names are fictional. Full background: `HANDOFF_EPR_Forensics_Demo.md`.

## Run

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python generate_data.py      # optional: data/ is already generated (seed 42)
.venv/bin/python server.py             # opens http://127.0.0.1:8600
```

`server.py --port 9000` picks another port. The app works fully offline: fonts, map outline and all scripts are bundled.
`python checks.py` prints the risk ranking in the terminal.

The previous Streamlit version still works as a fallback: `.venv/bin/streamlit run app.py` (http://localhost:8501).

## Files

| File | What it does |
|---|---|
| `generate_data.py` | Simulated CSVs with 7 planted fraudsters (fixed seed) |
| `checks.py` | 6 forensic checks, risk score, impact numbers, audit notice |
| `meter.py` | HMAC-SHA256 signing/verification for the tamper-proof meter |
| `server.py` | Small standard-library web server: runs the checks once at startup and serves `web/` plus a JSON API (`/api/data`, `/api/audit?r=R07`, `POST /api/meter/verify`). `/api/data` also carries per-recycler evidence (Benford digits, truck-speed histogram, monthly outgoing with the March rush) for the report exhibits. Restart it after changing data or checks |
| `web/` | The product UI: plain HTML/CSS/JS modules, no build step. `js/pages/` has one file per screen, `css/app.css` the design system, `css/pages.css` the per-screen styles |
| `web/assets/geo.json` | India and neighbours, from Natural Earth via world-atlas (public domain / ISC), built by `tools/build_geo.py` |
| `web/fonts/` | Red Hat Display, Red Hat Text and Source Code Pro (SIL Open Font License) |
| `app.py` | The older Streamlit dashboard, kept as a fallback |

## Design

A forensic-intelligence look rather than a dashboard template: editorial type, a light/dark interplay, and one dark "instrument" per screen.

- **Palette.** Warm ivory ground (`#f1ede3`) with near-black ink; deep navy (`#0d1b2e`) for the sidebar and the dark panels, with a sky-blue highlight (`#8fb8ea`) on dark. Risk bands: Critical red `#b8322a`, High amber `#c07a17`, Watch olive `#8d8f24`, Low blue-grey `#5d7088` (brighter variants inside dark panels). There is no green anywhere; "clear" reads as calm, not as approved.
- **Type.** Red Hat Display (Black for the big numbers, up to 128px), Red Hat Text for reading, Source Code Pro for IDs, references, timestamps and forensic values. Red Hat Mono was the intent but is not installed offline; swap it in `css/app.css` if you add the font files.
- **Form.** 2px corners, hairline rules, no shadows, gradients or glass. Numbered case references (`§01`, `GEO-01`, `PHY-01`…) and a kicker above each page title ("03 · Investigate · Geospatial intelligence").
- **Theming.** Every chart colour is a CSS custom property (`--c-ink`, `--c-crit`, `--c-sea`…). Adding the `.dark` class to a panel re-maps them, so the same chart code draws on light or dark. `BAND_HEX` in `js/core.js` holds `var(...)` strings; the SVG helper `s()` in `js/charts.js` routes them through `style.setProperty`.
- **Motion.** Transform and opacity only, ease-out `cubic-bezier(0.23, 1, 0.32, 1)`, staggered section reveals, the headline figure counting up, recycler chips sliding to their scores, gauge markers settling. Hover effects are gated to fine pointers, and everything has a `prefers-reduced-motion` fallback.

| Screen | Character |
|---|---|
| Risk ranking | Editorial masthead; a dark lead panel with 10,831 t and three integrated measures; a dark risk-distribution chart (chips stacked by score, band zones, audit threshold at 30, tonnage by band, selected-recycler readout linked to the table); the audit queue with score gauges, lettered E·M·T·C·B·D check cells and a threshold divider |
| Recycler report | A case file: dark header with case number, 128px score and status stamp; Exhibit A (claims vs capacity) beside a check register; six exhibits, one mini chart per check, failed ones on dark |
| Risk map | Dark geo-intel panel: graticule with degree labels, scale bar, corner brackets, extent readout |
| Certificate network | Dark investigation graph: dot grid, orbit guides, the loop marked as a case link |
| Physics check | Dark scientific instrument: calibrated scale with a needle, hatched zone past the 1× limit, stamp verdict |
| Tamper-proof meter | Dark secure console: signed ledger in mono, command-line status line |
| Brand due diligence | Dark exposure panel; supplier table with risky rows edged in their band colour; safer alternatives below |
| QR ground truth (mockup) | Rugged field handheld with GPS/sync status and a scan receipt; chain of custody from collection to certificate; recovery ledger by brand |
| Satellite (mockup) | Dark sensor view: grid overlay, area of interest, a detection box with confidence on every bale |

## Demo order (about 3 min, see handoff section 9)

1. **Risk ranking** (home): "Follow the evidence." The headline 10,831 t, then the risk distribution: chips slide to their scores. Hover a chip and its table row lights up; click one to inspect it, double-click to open its report
2. Click **MegaClaim Industries** (R07): its claims line runs far above the dashed capacity line in all 12 months, and the Electricity exhibit is the one on dark. Press **Generate audit notice**, then download it
3. **Physics check**: 100 kW × 720 h ÷ 0.515 kWh/kg = 139.8 t, so 681 t is IMPOSSIBLE. Press **Load** on any row of the table to compare
4. **Risk map**: Ghost Fleet (R09), with trucks from Ahmedabad implying 2,146 km/h. Switch to **All India**
5. **Certificate network**: the red R12 → R13 → R14 loop. Toggle **Ring only**
6. **Brand due diligence**: Spicenest Foods, 64% of its certificates at risk, plus safer alternatives
7. **Tamper-proof meter**: **Tamper with 5 readings**, then **Verify signatures**, which shows SIGNATURE INVALID. **Reset readings** afterwards
8. **QR ground truth** and **Satellite verification**: say "roadmap, mockup". On QR, press **Next scan** once to show the chain of custody update (10 seconds)

Expected ranking: R07 CRITICAL; R05, R09, R12, R13, R14 HIGH; R03 WATCH; rest LOW
(checked on seeds 1, 7, 42, 99 and 2024: all 7 caught, 0 false alarms).

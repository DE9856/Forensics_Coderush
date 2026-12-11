# EPR-Forensics — Demo Handoff

**Hackathon:** Code Rush — theme: Sustainability (cross-theme allowed)
**Team size:** 4
**Your job:** build a small, working demo on your laptop. The rest of the team is doing research and the PPT.
**Goal of the demo:** show judges, live, that our system catches fake plastic-recycling certificates using physics and data forensics, not paperwork.

> **Scope update (10 Dec 2026):** the demo was expanded from 4 screens to 9. New additions: impact counter, one-click audit notice, India risk map, brand due-diligence view, tamper-proof meter (software simulation), plus two clearly-labelled **mockups**: QR ground truth and satellite check. See sections 3, 5.4, 7, 8, 9 and 11. This is an ideathon demo: logic can be simplified or hardcoded where noted, but honesty rules (section 11) still apply.

---

## 1. The problem in 60 seconds

India has a law called **EPR (Extended Producer Responsibility)**. Companies that put plastic packaging on the market (called **PIBOs**: Producers, Importers, Brand Owners) must prove that the same amount of plastic was recycled. They prove it by buying **EPR certificates** from registered **plastic recyclers (PWPs, Plastic Waste Processors)** on CPCB's online portal. **1 certificate = 1 tonne recycled.**

The problem is that certificates are just data on a portal, so they can be faked.

Key facts (sources in section 12):

| Fact | Source |
|---|---|
| CPCB and state boards found **~7 lakh fake certificates**, **38x** the combined capacity of all plastic recyclers | CSE report, Down To Earth |
| Cement plants claimed to process **335.4 million tonnes/yr** of plastic against a capacity of **11.4 million tonnes/yr** (~29x) | CSE report, Down To Earth |
| Those fakes came from auditing just **4 of 2,348** registered recyclers | Lok Sabha question, Aug 2024 |
| India claims **17 million tonnes** of plastic packaging recycled since 2022, but CPCB estimates only **3.8 million tonnes/yr** of plastic waste. On paper, that's 4-5 years of all plastic waste cleared, yet cities are still full of it | Down To Earth |
| A certificate pays the recycler only **Rs 870-2,500 per tonne**, so faking is far cheaper than recycling | Down To Earth |
| India is the world's **#1 plastic polluter**: 9.3 million tonnes/yr, ~1/5 of the global total | Nature, 2024 |
| The UK has the same problem: in 2025 its Environment Agency stopped suspected fake recycling-note claims for **279,429 tonnes (£32.8m)** | Packaging Gateway |

**Pitch line:** *"CPCB audited 4 of 2,348 recyclers and found lakhs of fake certificates. We tell them which 4 to audit next."*

---

## 2. What already exists (and why we're different)

| Existing | What it does | Weakness |
|---|---|---|
| Recykal | Digital audits using weighbridge slips, e-way bills and geo-tagged photos | All inputs are documents uploaded by the recycler being checked |
| ReCircle ClimaOne | Traceability of plastic credits for brands | Only covers their own supply chain |
| EcoEx + TRST01 | Blockchain plastic credits | Blockchain proves a record wasn't *changed*, not that it was *true* |
| CPCB portal | Now requires GST e-invoices before certificates are generated | Fake GST invoices are already a big racket |
| QR-code rule (from 1 July 2025) | Plastic packaging must carry a QR code or barcode | Nobody uses this data for verification yet |

**Our uniqueness:** existing tools check whether the paperwork is consistent. We check whether the recycling was physically possible, using signals the recycler can't easily fake (electricity, truck travel times, number patterns, money/certificate flow graphs).

---

## 3. What the demo must show (scope)

A small web dashboard (Streamlit is easiest) with an **impact counter header** and **9 screens**.

**Core (detection):**

1. **Risk ranking:** all recyclers sorted by a 0-100 risk score ("who to audit first").
2. **Recycler report:** pick one recycler and see the plain-English reasons it was flagged, plus a chart of monthly claims vs the physical maximum. Includes a **one-click audit notice** (see 7).
3. **Certificate network:** a graph of who passes certificates to whom, with circular trading rings highlighted in red.
4. **Physics calculator:** judges type in a plant's electricity load and claimed tonnes, and it instantly says POSSIBLE or IMPOSSIBLE. This is the live "wow" moment.

**Additions (who uses it, what happens next, impact):**

5. **India risk map:** recyclers plotted on a map of India, coloured by risk, with impossible truck routes drawn as red lines.
6. **Brand view:** a brand (PIBO) picks its ID and sees what share of its certificates came from risky recyclers, plus safer recyclers to buy from. Shows a second paying customer: brands doing due diligence.
7. **Tamper-proof meter (software simulation):** simulated smart-meter readings, each signed with HMAC-SHA256. Edit any reading on stage → **SIGNATURE INVALID**. Answers "can't they fake the electricity data too?"
8. **QR ground truth (MOCKUP):** a phone-style screen where a waste collector scans the mandatory packaging QR code, plus a per-brand chart of "plastic claimed recycled" vs "packaging actually scanned back".
9. **Satellite check (MOCKUP):** a plant's yard shown "before/after" with a bale-count / activity indicator, labelled as roadmap.

Screens 8 and 9 are **illustrative mockups** and must say so on screen (section 11).

**Out of scope:** login, database, real CPCB integration, real satellite imagery, real phone app, real ESP32 hardware. (Stretch goals are in section 10.)

---

## 4. Tech stack (suggested)

- Python 3.10+
- `pandas`: data
- `networkx`: graph and cycle detection
- `plotly`: charts and network drawing
- `streamlit`: dashboard UI

```bash
pip install pandas networkx plotly streamlit
```

Folder layout:

```
epr-forensics/
├── generate_data.py   # makes simulated CSVs with planted fraud
├── checks.py          # the 6 forensic checks + risk score
├── meter.py           # HMAC signing/verification for the tamper-proof meter
├── app.py             # Streamlit dashboard
├── requirements.txt
└── data/              # generated CSVs
```

Note: the map must work **offline** on stage, so use `plotly` `scatter_geo` (built-in country outlines), not Mapbox/OpenStreetMap tiles.

---

## 5. Data: it's SIMULATED, and we must say so

Real certificate transactions are **not public**, so we generate a realistic fake dataset. Most recyclers are honest, and **7 have planted fraud** copied from real, documented fraud methods. The demo must show a visible banner: *"Demo data is simulated. Fraud patterns are modelled on documented real cases."* Our team motto is "keep it real", so never pretend it's live CPCB data.

### 5.1 The four CSV files

**`recyclers.csv`** (15 rows)

| column | example | meaning |
|---|---|---|
| recycler_id | R07 | ID |
| name | MegaClaim Industries | made-up name (use obviously fictional names, never real companies) |
| state | Gujarat | |
| lat, lon | 21.20, 72.85 | plant location |
| sanctioned_load_kw | 100 | electricity connection size (in real life it's on the plant's consent-to-operate document) |
| registered_capacity_tpa | 1342 | declared capacity, tonnes/year |

**`certificates.csv`** (15 recyclers x 12 months = 180 rows)

| column | example |
|---|---|
| recycler_id | R07 |
| month | 2025-04 (financial year Apr 2025 to Mar 2026) |
| tonnes_claimed | 681.0 |

**`eway_bills.csv`** (trucks bringing plastic waste IN to the recycler, a few thousand rows)

| column | example |
|---|---|
| bill_id | EWB00001 |
| recycler_id | R09 |
| origin_city, origin_lat, origin_lon | Ahmedabad, 23.02, 72.57 |
| tonnes | 23.4 |
| dispatch_time, arrival_time | ISO datetime |

Source cities to use: Bengaluru, Mysuru, Hubballi, Pune, Mumbai, Ahmedabad, Surat, Hyderabad, Chennai.

**`transfers.csv`** (certificates passed from recycler to brand, or recycler to recycler)

| column | example |
|---|---|
| transfer_id | T00001 |
| from_id | R12 |
| to_id | R13 or B03 (brands are B01-B06) |
| tonnes | 312.5 |
| date | 2026-03-28 |

### 5.2 How to generate honest recyclers

- **Monthly claims:** 45-85% of the physical maximum (formula in 6.1).
- **Incoming trucks:** total tonnes received = annual claimed output divided by a yield of 0.80-0.90.
- **Truck weight per bill:** `10 ** random.uniform(0, 2)`, which gives 1-100 tonnes, rounded to 0.1.
  > ⚠️ Lesson learned: this "log-uniform" spread naturally follows Benford's law. A narrow lognormal spread does **not**, and gives false Benford flags on honest recyclers.
- **Truck travel time:** road distance / random speed of 25-45 km/h, plus 1-4 hours of loading.
- **Transfers:** each month's certificates go to a random brand on a random day.

### 5.3 The 7 planted fraudsters (each based on a real fraud method)

| ID | Name | Planted pattern | Real-world basis |
|---|---|---|---|
| R07 | MegaClaim Industries | Load is only **100 kW** but claims **3.5-5x** the physical maximum every month | Certificates generated beyond capacity (the CPCB "38x" finding) |
| R05 | Paper Tiger Recyclers | Certifies output, but incoming trucks bring only **~15%** of that weight | "Certificates issued without processing any waste" |
| R09 | Ghost Fleet Recycling | **60% of trucks** arrive 0.5-2 h after dispatch from hundreds of km away | GST fake-invoice rackets generating e-way bills with no real goods movement |
| R03 | Shree Numbers Plast | Truck weights are invented: `random.randint(15, 60)` | Made-up numbers don't follow Benford's law (classic forensic accounting) |
| R12, R13, R14 | Loop Traders A/B/C | Pass the same certificates around **R12 → R13 → R14 → R12** (8 rounds, 200-400 t each) in the second half of March, then dump 300-600 t lots on brands on 25-31 March | Circular trading (GST tax-fraud pattern) plus a rush before the deadline |

Use a fixed random seed (e.g. `random.seed(42)`) so the demo looks the same every time.

### 5.4 Extra data for the new screens

**`meter_readings.csv`** (one simulated smart meter for an honest recycler and one for R07, daily readings for 30 days)

| column | example | meaning |
|---|---|---|
| reading_id | M0001 | |
| recycler_id | R07 | |
| date | 2026-03-01 | |
| kwh | 1984.2 | energy used that day |
| signature | hex string | `HMAC-SHA256(device_key, "recycler_id|date|kwh")` |

The device key is a hardcoded demo key in `meter.py`. A real product would use a per-device private key (public-key signatures).

**`qr_scans.csv`** (MOCKUP data, per brand per month)

| column | example |
|---|---|
| brand_id | B03 |
| month | 2025-10 |
| tonnes_scanned_back | 41.7 |

Generate it so that scanned-back tonnes are a small fraction of the tonnes each brand claims as recycled via certificates. This is illustrative only.

**Satellite check:** no data file. Use 2 static illustrative images (or simple drawn plots) per demo plant and a hardcoded "activity indicator". Mark it MOCKUP.

**Brands:** add a small `brands.csv` (B01-B06) with fictional brand names.

---

## 6. The forensic checks (the core logic)

Each check gives every recycler a **severity from 0 (clean) to 1 (worst)** plus a **plain-English reason**. These thresholds were tested on simulated data across several random seeds: every planted fraudster was caught, with no false alarms on honest recyclers.

### 6.1 Physics check (THE key idea)

Melting and re-pelletising plastic (extrusion) needs electricity. Lab measurements of recycled HDPE/PP extrusion settle at **0.515-0.838 kWh per kg**, and extrusion is 72-79% of total recycling energy. We use the **lowest** value (0.515), so our limit is **generous to the recycler**. If they exceed even that, it's impossible, not just suspicious.

```
max_tonnes_per_month = sanctioned_load_kw × 720 hours ÷ (0.515 × 1000)
```

Worked example for the pitch:
**100 kW × 720 h = 72,000 kWh → 72,000 ÷ 515 ≈ 140 tonnes/month maximum.**
If a 100 kW plant claims 600 tonnes, the certificates are physically impossible.

- `ratio = worst_month_claim / max_tonnes_per_month`
- `severity = clamp(ratio − 1, 0, 1)` (2x the limit or more = full severity)
- Reason example: *"Claimed up to 681 t/month, but a 100 kW connection can process at most 140 t/month (4.9x the limit, 12/12 months impossible)"*

### 6.2 Mass-balance check

You can't get more plastic out than went in. Allow a generous **95% maximum yield** (some weight is always lost as dirt, labels and moisture).

- `allowed_output = total_truck_tonnes_in × 0.95`
- `ratio = total_certified_output / allowed_output`
- `severity = clamp(ratio − 1, 0, 1)`

### 6.3 Logistics check (teleporting trucks)

For each e-way bill: distance = haversine(origin city, recycler location); hours = arrival − dispatch; speed = km / hours.

- Flag a bill if the **average speed is above 80 km/h** (Indian trucks average far less door to door).
- `severity = min(1, 2 × share_of_impossible_bills)`
- Reason shows the worst example, e.g. *"Ahmedabad → plant, 888 km in 0.8 h = 1158 km/h"*

Haversine formula (Earth radius 6371 km):
```python
def haversine_km(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = map(math.radians, (lat1, lon1, lat2, lon2))
    h = math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return 2 * 6371 * math.asin(math.sqrt(h))
```

### 6.4 Benford's law check (invented numbers)

In genuine measurements, the first digit is 1 about 30% of the time and 9 only about 5% of the time: `P(d) = log10(1 + 1/d)`. Humans inventing numbers spread digits too evenly.

- Take the first non-zero digit of every truck weight for that recycler. You need **at least 50** values.
- Compute chi-square against the Benford expected counts, with **8 degrees of freedom**.
- p-value without scipy (exact formula for 8 degrees of freedom):
  ```python
  def chi2_pvalue_df8(x):
      h = x / 2
      return math.exp(-h) * (1 + h + h**2/2 + h**3/6)
  ```
- Flag if **p < 0.001**. Severity is 1.0 if p < 1e-6, otherwise 0.5.
  > ⚠️ Lesson learned: don't use the popular "MAD > 0.015" rule. It's meant for huge samples and gave false flags on honest recyclers with ~150-200 bills. Chi-square accounts for sample size.
- Present Benford as a **statistical warning, not proof**. That's why its weight is low.

### 6.5 Circular trading check (graph)

Build a directed graph: nodes = recyclers and brands, edge = certificates moved from A to B (sum the tonnes).

```python
g = nx.DiGraph()   # add edges from transfers.csv
for cycle in nx.simple_cycles(g, length_bound=5):   # networkx >= 3.1
    ...  # every recycler in a cycle -> severity 1
```

Genuine certificates flow one way, from recycler to brand. A loop means the same certificates are being recycled on paper to look like volume. (This is directly borrowed from GST circular-trading research; see sources.)

### 6.6 Deadline-rush check

The share of a recycler's outgoing certificate tonnes transferred between **15 and 31 March** (end of the financial year).

- `severity = clamp((share − 0.20) / 0.40, 0, 1)` (flags start above 20%)

### 6.7 Risk score

Points at full severity (hard physical impossibilities count most), **capped at 100**:

| check | points |
|---|---|
| physics | 60 |
| mass_balance | 50 |
| logistics | 40 |
| circular | 40 |
| benford | 15 |
| deadline | 10 |

`risk_score = min(100, Σ points × severity)`

Bands: **CRITICAL ≥ 60**, **HIGH ≥ 30**, **WATCH ≥ 10**, **LOW < 10**.

Expected result with the planted data: R07 is CRITICAL; R05, R09, R12, R13 and R14 are HIGH; R03 is WATCH; every honest recycler is LOW.

---

## 7. Dashboard screens (build in this order)

1. **Header:** title "EPR-Forensics", a one-line tagline, and the yellow **"Demo data is SIMULATED"** banner. Four metric tiles: recyclers checked, flagged (score ≥ 30), critical, total tonnes analysed.
   - **Impact counter** (second row of tiles): tonnes of certificates flagged as physically unsupported (sum, over flagged recyclers, of claims above the physics limit or the mass-balance limit), the same figure phrased as "tonnes of plastic possibly never recycled", and its certificate value at Rs 870-2,500/t (show it as a range). Label it "in this simulated dataset".
2. **Tab "Risk ranking":** table of recycler_id, name, state, risk score (as a progress bar), band and number of flags, sorted high to low.
3. **Tab "Recycler report":** a dropdown to pick a recycler.
   - Big heading: name, score and band
   - Every reason as a red box, or a green "No red flags" box
   - Bar chart of monthly claims with a **red dashed line at the physical maximum** (this chart sells the idea)
   - 3 numbers: waste received by truck, output certified, implied yield %
   - **"Generate audit notice" button:** builds a short inspection memo (recycler details, score, each flag with its evidence numbers, recommended on-site checks such as "inspect meter, weighbridge records, e-way bills for listed dates"). Show it on screen and offer it as a download (`st.download_button`, Markdown or plain text). Header says "DRAFT, generated from simulated data".
4. **Tab "Certificate network":** plotly network drawing (`nx.spring_layout(g, seed=3)`). Brands are squares, recyclers are circles coloured green→red by risk, and ring edges are thick red.
5. **Tab "Physics calculator":** inputs for load (kW), hours per day and claimed tonnes. Show the working, e.g. "100 kW × 24 h × 30 days = 72,000 kWh → max 140 t", then a big IMPOSSIBLE (red) or POSSIBLE (green) verdict.
6. **Tab "Risk map":** `plotly` `scatter_geo` zoomed on India. Recyclers are dots coloured by risk band, sized by tonnes claimed, with hover text showing name, score and band. Draw red lines from origin city to plant for e-way bills flagged as impossible (R09). Must work offline.
7. **Tab "Brand view":** dropdown of brands B01-B06. Show:
   - tonnes of certificates bought, and the % from CRITICAL/HIGH recyclers (big number, red if > 10%)
   - a breakdown table/bar of certificate tonnes per source recycler, coloured by band
   - "Safer suppliers": LOW-band recyclers ranked by score
8. **Tab "Tamper-proof meter":** load `meter_readings.csv` into `st.data_editor` so readings can be edited live. Re-verify every row's HMAC; rows that fail show **SIGNATURE INVALID** in red, valid rows a green tick. Also show "metered energy this month → max tonnes possible" vs tonnes claimed, using the physics formula with **measured kWh** instead of sanctioned load. A small explainer: "In production this runs on an ESP32 + energy sensor that signs each reading."
9. **Tab "QR ground truth (MOCKUP)":** left side, a phone-shaped card with a fake "Scan packaging QR" flow (button → "Scanned: B03 · 500 ml bottle · PET · logged at Pune"). Right side, a per-brand bar chart: tonnes claimed recycled vs tonnes scanned back. Banner: "Illustrative mockup, not live data."
10. **Tab "Satellite check (MOCKUP)":** pick a plant; show two illustrative yard images or simple drawings ("Mar 2025" vs "Mar 2026") with a hardcoded "bale activity" indicator and night-light trend. Banner: "Roadmap feature, illustrative only. Satellite evidence is supporting, not proof."

Streamlit tips: use `st.tabs`, `st.metric`, `st.dataframe` with `st.column_config.ProgressColumn`, `st.plotly_chart`, `st.error` / `st.success`. Wrap CSV loading in `@st.cache_data`.

---

## 8. Step-by-step build plan

| Step | Task | Done when |
|---|---|---|
| 1 | Set up folder + install libs | `python -c "import streamlit, networkx"` works |
| 2 | Write `generate_data.py` (section 5) | 4 CSVs appear in `data/` |
| 3 | Write `checks.py` with the physics check only, and print results | R07 is flagged and the others are clean |
| 4 | Add mass-balance + logistics | R05 and R09 are flagged |
| 5 | Add Benford | R03 is flagged, **no honest recycler flagged** (if they are, recheck 5.2) |
| 6 | Add circular + deadline | R12-R14 flagged with the ring shown in the reason |
| 7 | Add risk score + bands, plus a `__main__` that prints the ranking | Ranking matches the expected result in 6.7 |
| 8 | Test with 3-4 different random seeds | Still 7 caught, 0 false alarms |
| 9 | Build `app.py`: header + ranking tab | `streamlit run app.py` opens in the browser |
| 10 | Report tab with the claims-vs-limit chart | |
| 11 | Network tab | Red ring visible |
| 12 | Physics calculator tab | Typing 100 kW / 500 t shows IMPOSSIBLE |
| 13 | Impact counter tiles in the header | Numbers shown, labelled "simulated dataset" |
| 14 | Audit notice button on the report tab | Memo appears and downloads for R07 |
| 15 | Risk map tab | Map shows offline, R09's impossible routes in red |
| 16 | Brand view tab | At least one brand shows a high risky-certificate % |
| 17 | `meter.py` + meter data + meter tab | Editing one kWh value flips that row to SIGNATURE INVALID |
| 18 | QR mockup tab | Mockup banner visible |
| 19 | Satellite mockup tab | Mockup banner visible |
| 20 | Rehearse the demo script (section 9) on the laptop that will be used on stage, **offline** | |

---

## 9. Demo script (about 3 minutes)

1. **Calculator first (the hook):** "A recycler has a 100 kW connection. How much plastic can it melt in a month?" Type it in: max 140 t. "It sold 600 tonnes of certificates." Show IMPOSSIBLE.
2. **Impact counter + ranking:** "Across this dataset, X tonnes of certificates are physically unsupported: plastic that's probably still in the environment. We ran 6 checks on every recycler. None of them trust the recycler's own paperwork." Point to the top of the list.
3. **R07 report:** bars far above the red line every month. Click **Generate audit notice**: "The regulator gets an inspection order with the evidence, in one click."
4. **Map:** "R09's trucks from Ahmedabad arrive in 48 minutes. That's over 1,000 km/h." Show the red routes.
5. **Network:** "These three pass the same certificates in a circle, the same trick used in GST fraud, then dump them on brands days before the deadline."
6. **Brand view:** "Brands face penalties for fake certificates. Brand B0x just learned 40% of theirs are high-risk, and here's who to buy from instead."
7. **Meter:** "Can't they fake the electricity data too? Not with a signed meter." Edit one reading → SIGNATURE INVALID.
8. **Roadmap (10 seconds, mockups):** QR scans from waste collectors and satellite checks add ground truth from the bottom and from the sky.
9. **Close:** "Data here is simulated because certificate data isn't public. But every check uses data the rules already require: sanctioned load, e-way bills, and portal transfers."

---

## 10. Stretch goals (beyond this demo)

The software versions of the meter, map, QR and satellite ideas are now in scope (section 3). The real versions remain stretch goals:

1. **Real tamper-evident energy meter (hardware).** An ESP32 + PZEM-004T energy sensor (or a CT clamp sensor) reads kWh, signs each reading and sends it to the dashboard, replacing the simulated `meter_readings.csv`. A real product would use public-key signatures, not a shared HMAC key. This is the "digital MRV" idea from carbon markets.
2. **Real satellite layer.** In Google Earth Engine, Sentinel-2 images of a plant's yard (are waste bales physically there?) and VIIRS night-time lights. Use this only as supporting evidence: research says determining from space whether a factory is operating is still hard.
3. **Real QR ground truth.** A working phone page where a kabadiwala scans the mandatory QR code on collected packaging, building bottom-up evidence of how much of each brand's plastic actually comes back.

---

## 11. Rules for honesty (judges will ask)

- Always show the **"simulated data"** banner.
- Use **fictional** recycler names. Never name a real company as a fraudster.
- Real things we can claim: the statistics, the physics constant, the method, and the fact that the required data exists (sanctioned load is in consent-to-operate documents, e-way bills are in GST, and transfers are on the CPCB portal).
- Physics limit caveat: the 0.515 kWh/kg value comes from lab-scale extrusion. Industrial lines differ, which is why we use the lowest value, making our limit generous.
- Benford = warning, not proof.
- The **QR** and **satellite** tabs are **mockups** and must carry a visible "illustrative / roadmap" banner. Never present them as working detection.
- The **meter** tab is a software simulation of the hardware idea: say so. The signature check itself is real cryptography.
- **Impact counter** and **audit notice** numbers come from simulated data: label them that way.

Likely judge questions:

- *"Where will you get real data?"* Sanctioned load from state pollution board consent documents and electricity boards; e-way bills via GST (with regulator access); transfers from the CPCB EPR portal. Our tool is built for **regulators and brands doing due diligence**.
- *"Can't a fraudster just declare a bigger sanctioned load?"* That's a physical connection on electricity board records, so it can be cross-checked. Real consumption from smart meters is stretch goal #1.
- *"How is this different from Recykal or blockchain?"* They verify documents. We verify physics.

---

## 12. Sources (for the PPT team and for answering judges)

- CSE / Down To Earth, 7 lakh fake certificates, 38x capacity, cement co-processing 335.4 vs 11.4 Mt: https://www.downtoearth.org.in/waste/70k-fake-certificates-major-polluters-missing-misuse-of-epr-legislation-worsening-indias-plastic-problem-shows-cse-report
- Lok Sabha Q.2166 (Aug 2024), audit of 4 of 2,348 recyclers: https://eparlib.sansad.in/bitstream/123456789/2979359/1/AU2166_3Jrn7f.pdf
- Down To Earth, 17 Mt recycled on paper, 3.8 Mt/yr waste, Rs 870-2,500 per tonne: https://www.downtoearth.org.in/waste/plastic-regime-needs-transparency
- CSE recycling under-capacity (flexible plastic): https://www.outlookbusiness.com/planet/how-indias-plastic-waste-rules-are-hollowed-out-by-loopholes-and-lax-enforcement
- Nature 2024, India the #1 plastic polluter (9.3 Mt/yr): https://www.nature.com/articles/s41586-024-07758-6
- CPCB report to NGT, GST e-invoice requirement: https://www.greentribunal.gov.in/sites/default/files/news_updates/REPORT%20BY%20CPCB%20IN%20O.A.%20NO.%20993%20OF%202024%20&%20O.A.%20NO.%20926%20OF%202024.pdf
- QR/barcode mandate from 1 July 2025: https://www.mondaq.com/india/waste-management/1622846/enhancing-transparency-and-traceability-new-amendments-in-plastic-waste-management-rules-notified-on-23rd-january-2025
- UK fraud, 279,429 t / £32.8m disrupted in 2025: https://packaging-gateway.com/features/uk-prn-shortage-exposes-gap-between-recycling-targets-and-infrastructure
- UK fraud methods (landfilled material, double-counted bales): https://www.mondaq.com/uk/waste-management/1799764/waste-packaging-fraud-investigations-and-prosecution-risks
- Extrusion energy, 0.515-0.838 kWh/kg: https://www.preprints.org/manuscript/202607.0131
- Extrusion = 72-79% of recycling energy: https://www.mdpi.com/2071-1050/18/8/3862
- GST circular trading with graph learning (IIT Hyderabad): https://arxiv.org/abs/2208.07660 and https://arxiv.org/pdf/1710.10836
- Fake GST invoices and e-way bills without goods movement: https://www.businesstoday.in/amp/india/story/shell-firms-circular-trading-fake-gst-invoice-frauds-continue-despite-safeguards-515130-2026-02-08
- Satellite factory monitoring (thermal infrared): https://mdpi-res.com/d_attachment/remotesensing/remotesensing-16-00768/article_deploy/remotesensing-16-00768.pdf
- NBER, ML on night lights/pollution to estimate plant output: https://www.nber.org/system/files/working_papers/w33619/w33619.pdf
- Digital MRV (IoT + cryptography) pilots: https://goldstandard.org/sites/default/files/digitalmrv_climate_check_report.pdf
- Existing players: Recykal (https://www.deccanherald.com/india/karnataka/bengaluru/waste-grows-producer-responsibility-falls-short-3753017), ReCircle (https://www.gsma.com/solutions-and-impact/connectivity-for-good/mobile-for-development/blog/building-a-national-circular-supply-chain-platform-recircles-climaone-platform-in-india/), EcoEx + TRST01 (https://www.latestly.com/agency-news/business-news-plastic-credits-a-transitionary-tool-to-offset-plastic-footprint-4017023.html)

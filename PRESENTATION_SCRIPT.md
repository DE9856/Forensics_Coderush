# EPR-Forensics: ideathon presentation script

Team SKY-FLYERS. The same text is in each slide’s speaker notes in `EPR-Forensics Code Rush ideation deck (5).pptx`.

| Presenter | Slides |
|---|---|
| Aravindh | 1–4 (cover, problem, why it happens, sources) and 13–15 (uniqueness, impact, close) |
| Balaji | 5–8 (solution, physics, six checks, risk score) |
| Deepesh | 9–12 (architecture, working prototype, inside the prototype, hackathon plan) |

## Aravindh

### Slide 1 · Cover

Good morning. We are team SKY-FLYERS: I’m Aravindh, with Balaji and Deepesh. Our project is EPR-Forensics. It catches fake plastic-recycling certificates using physics and data forensics, not paperwork. It sits where sustainability meets cybersecurity: we treat recycling fraud the way security teams treat intrusions, with forensic evidence and cryptographically signed data.

### Slide 2 · The problem

Let me start with why this matters. Four numbers, each from a published source.

One: according to a 2024 study in Nature, India is now the world’s largest plastic polluter, 9.3 million tonnes a year, about a fifth of the world’s total.

Two: on paper, India has recycled 17 million tonnes of plastic packaging since 2022. But CPCB itself estimates we generate only about 3.8 million tonnes a year. So the records say we cleared four to five years of plastic, while our cities and rivers are still full of it.

Three: CPCB and state pollution boards found about 7 lakh fake recycling certificates, 38 times what the recyclers could actually produce.

Four: they found all of that by auditing just four of 2,348 recyclers. That’s from a Lok Sabha answer in 2024. Nobody knows where to look next.

### Slide 3 · Why it happens

Why does this happen? Under the EPR law, every brand that sells plastic packaging must buy recycling certificates. One certificate means one tonne recycled. Recyclers generate these certificates on CPCB’s online portal and sell them. But the portal only checks paperwork: invoices and returns. Nobody checks whether the plastic was physically recycled.

And faking pays: a certificate sells for just 870 to 2,500 rupees a tonne, real recycling capacity is short, and the UK has exactly the same problem.

### Slide 4 · Our sources

Everything I just said comes from published sources, not assumptions. On the left, research papers: the Nature study that ranks India first in plastic pollution, and the energy studies we use for our physics check. In the middle, government records: CPCB’s own findings on fake certificates, and a Lok Sabha answer from the Environment Ministry showing only four recyclers were audited. On the right, policy research from the Centre for Science and Environment, and the same fraud happening in the UK. Every slide in this deck shows its source at the bottom.

So the problem is real and documented. Now Balaji will explain how we solve it.

## Balaji

### Slide 5 · Proposed solution

Thank you, Aravindh. Our solution is EPR-Forensics, a credit score for recyclers. Instead of trusting the paperwork, we test every certificate against signals that are very hard to fake.

It works in three steps. Check: test every certificate against electricity limits, truck travel times, number patterns and certificate flows. Rank: give every recycler a risk score from 0 to 100, where every point comes with a reason. Act: regulators get a ranked audit queue and audit notices, and brands see which of their certificates are risky.

In one line: CPCB audited four recyclers. We tell them which four to audit next.

### Slide 6 · The core check: physics

Our strongest check is physics. To recycle plastic you melt it in an extruder, and that needs electricity. Every plant has a fixed sanctioned electricity load on its documents.

Take a 100 kilowatt plant running 24 hours a day for a month: that’s 72,000 units of electricity. Research measures extrusion at 0.515 kilowatt-hours per kilo at best. So that plant can process at most 140 tonnes a month.

In our demo, one recycler claims 681 tonnes. That’s 4.9 times the limit: 541 tonnes of certificates with no plastic behind them.

We deliberately use the lowest energy value, so we give the recycler every benefit of the doubt. Paperwork can be forged; physics can’t.

### Slide 7 · Six forensic checks

Physics is one of six checks, and each one is borrowed from another field.

Mass balance: you can’t get more plastic out than the trucks brought in. Logistics: if e-way bills say a truck covered 1,200 kilometres in half an hour, it never happened. That’s the same trick used in GST fake-invoice rackets. Benford’s law, from forensic accounting, catches invented numbers. Circular trading: researchers at IIT Hyderabad catch GST fraud by finding loops in transaction graphs, and we do the same with certificates. And deadline rush catches certificates dumped right before 31 March.

And all six checks feed into one score. Here’s how.

### Slide 8 · The risk score

All six checks feed one risk score, and every point in it comes with a reason.

Each check gives a severity from zero, meaning clean, to one, meaning full points. The points reflect how strong the evidence is. A physical impossibility is proof, so physics is worth up to 60, mass balance 50 and impossible truck trips 40. A certificate loop is a strong pattern, also 40. Benford’s law is only a statistical warning, so it gets 15, and the deadline rush is a timing signal worth 10. We add them up and cap the total at 100.

Thirty or more puts a recycler in the audit queue, and sixty or more is critical. For example, MegaClaim claims 4.9 times its power limit, so physics gives the full 60 points: critical.

One hard physical failure is enough to get audited. A statistical oddity on its own never is, so an honest recycler with unusual numbers isn’t accused on statistics alone.

Deepesh will now show you the architecture and our working prototype.

## Deepesh

### Slide 9 · Final architecture

Thanks, Balaji. This is the full system we will build, left to right.

One, sources: the CPCB EPR portal, GST e-way bills and e-invoices, plant consent records with the sanctioned load, signed smart meters, packaging QR scans and satellite images.

Two, ingest: connectors pull the data, meter signatures are verified, and records are matched to one recycler ID and stored.

Three, the forensic engine: our six checks, plus satellite and QR checks, combined into an explainable risk score.

Four, services: a secure API, audit notices, alerts and a tamper-proof log. Five, users: the regulator console, brand portal and public risk map.

All of this runs on data the rules already require: the sanctioned load is in the plant’s consent records with the state pollution board, e-way bills and e-invoices are in GST, which regulators can access, and certificate transfers are on the CPCB EPR portal. The engine is Python, with pandas and NetworkX, on PostgreSQL with PostGIS for the map and a graph store for the certificate network.

The blocks with a blue edge already work in our prototype. Here’s what it does today.

### Slide 10 · Working prototype

Before this round, we built a working prototype to test the idea. The six checks run on a simulated dataset: 15 fictional recyclers, seven of them with planted frauds, each copied from a real documented fraud method.

It caught all seven: six flagged for audit and one put on watch, with no false alarms on the eight honest recyclers. We got the same result across five different random seeds. In this dataset, 10,831 tonnes of certificates, almost a quarter of everything certified, have no physical backing.

Here’s what’s inside it.

### Slide 11 · Inside the prototype (screenshots)

Top left, the report for our top suspect: it claims 4.9 times what its power supply can melt, and the regulator gets an audit notice in one click. Next, the physics check: change the numbers and the verdict updates instantly. Top right, the risk map: one recycler’s trucks from Ahmedabad would need to travel at 2,146 kilometres an hour.

Bottom left, the certificate network: three recyclers pass the same certificates around in a loop. Then the brand view: one brand learns that 64 percent of its certificates come from risky recyclers. And the tamper-proof meter: edit one reading and its signature fails.

The data is simulated because certificate data isn’t public, but the detection is real code.

_(If a judge asks to see it live: python server.py, open http://127.0.0.1:8600, show the physics check.)_

### Slide 12 · What we’ll build in the hackathon

The prototype proves the detection works. In the hackathon, we’ll build three features that make it usable, one per team member.

First, judge becomes the fraudster: you invent a recycler, enter its power load, claims and truck trips, and our six checks score it live. That proves nothing is hardcoded.

Second, QR ground truth: since July 2025, plastic packaging must carry a QR code. A waste picker scans a real pack on a phone, and the brand’s recovery ledger updates live. That turns our mockup into a working feature.

Third, email and Telegram alerts: when a recycler crosses the audit threshold, the regulator gets the audit notice by email and brands holding its certificates get a Telegram message.

All three build on the scoring engine that already works. Back to Aravindh.

## Aravindh

### Slide 13 · Uniqueness

So what makes this different? We studied what already exists. Recykal does digital audits, but with documents the recycler uploads itself. ReCircle tracks only its own supply chain. EcoEx uses blockchain, which proves a record wasn’t edited, not that it was true in the first place. CPCB now asks for GST invoices, but fake GST invoices are already a racket. And the new QR codes create data nobody uses yet.

Everyone checks paperwork. We found no existing tool that checks whether the recycling was physically possible. That’s what we do.

### Slide 14 · Impact

Who benefits? Regulators go from auditing four recyclers to a ranked list covering all of them, with evidence ready. Brands avoid buying fake certificates, which would leave them non-compliant and liable for penalties. Honest recyclers and waste pickers stop being undercut by cheap fakes. And citizens: every fake certificate is a tonne of plastic that was probably burned or dumped, and India already burns 5.8 million tonnes a year.

It scales because it runs on data the rules already require, and the same engine works for e-waste, battery and tyre EPR.

### Slide 15 · Close

To sum up: paperwork can be forged, physics can’t. CPCB audited four recyclers and found lakhs of fake certificates. We tell them which four to audit next.

Thank you. We’re happy to take questions.

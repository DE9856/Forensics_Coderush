# Real QR scanning (owner: Balaji, branch `feature/qr-scan`)

**For Balaji's Claude:** read [`README.md`](README.md) in this folder first: the run commands, `hub.py`, file ownership and git rules are there. Then build this.

## Goal

Turn the **QR ground truth** page (`#/qr`, now a MOCKUP with fake scans in `web/js/pages/qr.js`) into a working feature: a phone scans a QR code on a pack, the scan is recorded against the brand, and the page updates live. The pitch line: *"since July 2025, plastic packaging must carry a QR code. A waste picker scans a real pack on a phone, and the brand's recovery ledger updates live."*

## Your files

- `features/qr.py`: backend (stub exists)
- `web/scan.html` + `web/js/scan.js` (new): the **phone page**. Standalone and mobile-first, with no sidebar. The server already serves any file in `web/`, so it's at `/scan.html`.
- `web/js/pages/qr.js`: the dashboard page (convert it from mockup to live)
- `web/css/qr-live.css`: your styles (already linked from `index.html`; link it from `scan.html` too); prefix classes with `qrl-`
- `web/js/vendor/`: third-party JS you vendor in (no npm, no CDN at demo time: the venue internet may be bad)

## QR code format

Use our own scheme for printed demo packs, for example:

```
EPR1|<serial>|<brand_id>|<material>|<grams>        e.g.  EPR1|7A41-90C2|B05|MLP|200
```

- Make a **printable sheet** of demo codes (for example `/qr-sheet.html` or a `GET /api/qr/sheet` page), 2–3 packs per brand with unique serials. Generate the codes in the browser with a vendored library (such as `qrcode-generator`, MIT).
- **Real packs from a shop:** their QR is usually a brand URL, not our format. Don't reject it. Show "Unregistered pack: which brand?" with a brand picker (B01–B06 from `store.data.brands`), then record it. This makes the "scan a real pack" promise true.

## Backend

- `POST /api/qr/scan` with body `{code, brand_id?, kg?, aggregator?, lat?, lon?}`. Parse the code; on our format, take the brand from the code.
  - **Reject duplicate serials** with `(409, {"error": "already scanned", "first": {...}})`. This is the anti-copying point from the page's own "What this would and would not prove" list, so make it visible in the demo.
  - Record it in an in-memory scan log (time, serial, brand, kg, material, GPS, aggregator).
  - Add the weight to the brand's ledger: in `d["qr_scans"]` (`brand_id, month, tonnes_scanned_back`), add the tonnes to the brand's existing `2026-03` row (the dataset's last month). Don't append a second row, or the monthly chart shows March twice. Then call `hub.rebuild(d, reason="qr", context={"source": "qr"})`.
  - Return the scan plus the brand's updated `qr_scanned` total and ratio.
- `GET /api/qr/scans`: the scan log, newest first, for the dashboard to poll.
- Clear the log and the dedupe set on `@on("rebuilt")` when `reason == "reset"`.

**Scale honesty:** one pack is about 0.2 kg against thousands of tonnes per brand, so the ledger bar won't visibly move. Let the aggregator enter the **bale weight in kg** (the mockup already shows "Weighed 42 kg"), and show live scans in their own panel (count, kg today, latest scans feed). Don't fake a big jump.

## Phone page (`/scan.html`)

- Camera scanning: use the `BarcodeDetector` API where it exists (Chrome on Android), otherwise a vendored **jsQR** (Apache-2.0) on video frames.
- **Gotcha: browsers allow the camera only on HTTPS or localhost.** A phone opening `http://192.168.x.x:8600` gets no `getUserMedia`. Options, best first:
  1. A fallback that always works: `<input type="file" accept="image/*" capture="environment">`. The phone camera takes a photo, and jsQR decodes it. Build this first.
  2. An HTTPS tunnel, e.g. `cloudflared tunnel --url http://localhost:8600`. This gives a public `https://…trycloudflare.com` URL, so the app is reachable by anyone with the link while it runs.
  3. Self-signed HTTPS in `server.py` (`ssl` module). Phones show a scary warning, and it's a shared file, so this is the last resort.
- Run the server with `python server.py --host 0.0.0.0`. Show the laptop's LAN URL as a QR on the dashboard, so the judge's phone opens `/scan.html` in one step.
- After a scan, show a big clear result: pack, brand, "Recorded" or "Duplicate: already scanned at 10:42", a kg field, and a Submit button. Use the phone's GPS if permitted (the same HTTPS rule applies to geolocation, so make it optional).

## Dashboard (`#/qr`)

- Remove the MOCKUP banner, and in `app.js` remove `mock: true` from the `qr` nav entry (these are the only shared lines you edit; keep it to those). Move QR out of the *Roadmap* group if you like.
- Replace the fake `SCANS` with real ones from `GET /api/qr/scans`. Poll every 2 s (or use server-sent events) so a scan on the phone appears on the laptop screen without a refresh. That's the wow moment.
- Keep the chain-of-custody idea, filled from the latest real scan. Steps beyond "Scanned at collection" can stay illustrative, but label them as such.
- The recovery ledger and the monthly chart read `store.data.brands[].qr_scanned / qr_months`. Call `loadData()` after new scans.

## Done when

- [x] A printed demo QR scanned from a phone appears on the laptop's `#/qr` within about 3 s, with the right brand.
- [x] Scanning the same printed code again is rejected as a duplicate, visibly on both screens.
- [x] A real shop pack can be recorded via the brand picker.
- [ ] Works on Android Chrome **and** iPhone Safari (at least through the photo fallback). _Android: done. iPhone: still to test._
- [x] Reset clears the live scans.
- [x] Tested on a phone hotspot with the laptop joined to it (the venue Wi-Fi fallback). _Android, 2026-12-11._

## Status

_Balaji's Claude: keep this section current (what works, what's next, any blocker). It replaces `MEMORY.md` updates on this branch._

Updated 2026-12-11 (all 5 stages done; master merged in; PR into `master` is next).
- Works: `POST /api/qr/scan` (EPR1 repeat serial: 409 `already scanned`; real shop packs recorded as `serialised: false`, only the same code from the same phone within 10 s refused), `GET /api/qr/scans` (`{seq, scans, rejected, stats}`), `GET /api/qr/check?code=` (preview; with `&attempt=1`, as the phone sends it, a repeat serial is logged under Duplicates blocked), `GET /api/qr/sheet` (printable A4, 18 fixed serials), `GET /api/qr/lan` (phone link), ledger into the brand's `2026-03` row via `rebuild`, cleared on reset.
- Works: phone page `/scan.html` (photo + jsQR retries, live camera on HTTPS only, type code, brand picker + required kg for shop packs, duplicate = red card + Scan next). Verified on Android over a phone hotspot (plain http).
- Works: dashboard `#/qr` (2 s poll, stats, Latest scans, Duplicates blocked, ledger/chart via `loadData()`, chain of custody, phone-link QR; eyebrow and breadcrumb say "Live verification"). Shared edit: `mock: true` removed from the qr nav entry in `app.js` (nav entry itself still in the Roadmap group).
- Tests (headless Chrome, on master merged in): API 30/30, sheet 44/44, phone 29/29, dashboard 34/34, phone+laptop end-to-end 14/14, no console errors.
- Left: iPhone Safari by hand (checklist below), then the PR.
- Known, not ours: leaving `#/map` logs SVG NaN console errors (also on master).

Manual phone checklist (server: `python server.py --host 0.0.0.0`, laptop on the phone's hotspot; reset between runs):
1. Android Chrome: scan the `#/qr` phone-link QR, photo a sheet code, Submit: laptop feed shows it within 3 s. _Passed._
2. Android: photo the same code: red Duplicate on the phone, and a row under Duplicates blocked on the laptop.
3. iPhone Safari: open the same URL (type it, or scan the link QR with the Camera app).
4. iPhone: Take photo of QR, choose Take Photo, photo a different sheet code, Submit: Recorded, and on the laptop within 3 s.
5. iPhone: photo that code again: red Duplicate card, and on the laptop under Duplicates blocked.
6. Either phone: photo a real shop pack's QR, pick its brand, enter kg, Submit: Recorded + Unserialised note; laptop shows Unserialised.
7. Laptop: Reset (`POST /api/reset`): both feeds empty; the sheet code scans fresh again.
- Blockers: none.

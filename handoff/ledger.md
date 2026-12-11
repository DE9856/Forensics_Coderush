# Evidence ledger: tamper-evident, can't-sell-twice (owner: Balaji, branch `feature/ledger`)

**For Balaji's Claude:** read [`README.md`](README.md) in this folder first: the run commands, `hub.py`, file ownership and git rules are there. Then build this. (QR scanning, Balaji's first feature, is merged; its brief is in git history: `git show b18f64e:handoff/qr-scan.md`.)

## Goal

The team asked "should we put certificates and meter readings on a blockchain?" The answer we settled on: **a blockchain can't tell a true record from a fake one**. If a fake certificate goes on a chain, it's a permanent fake. Our six checks catch the lie at the source. What a ledger *does* add is two things the checks can't:

1. **No rewriting history.** Once a meter reading, certificate or QR scan is recorded, nobody can quietly change it later, not even whoever runs the server. Any edit breaks the chain at exactly that entry.
2. **No selling the same certificate twice.** Each certificate has one owner at a time. Reselling one you've already sold is refused, by design.

So we build a **hash-chained, append-only ledger** inside our server (the core idea of a blockchain, without wallets, fees or putting commercial data in public). As a stretch goal, we anchor its latest hash on a public blockchain, so even we can't rewrite it.

Pitch line: *"Physics catches the lie; the ledger makes sure it can't be rewritten or sold twice."*

Judge-mode demo moments (the same "judge becomes the fraudster" idea as Aravindh's feature):
- **Tamper:** the judge edits an old meter reading (5,090 kWh → 9,000 kWh). The ledger page shows the chain breaking at exactly that entry, and the reading's device signature failing too.
- **Double-sell:** the judge tries to sell certificate `T00001` (already sold by R09 to B05) to another brand. It's refused: "already sold to Spicenest Foods on 2025-04-01, ledger entry #N".

## Your files

- `features/ledger.py`: backend (stub exists on `master`)
- `web/js/pages/ledger.js`: the `#/ledger` page (stub exists; nav entry "Evidence ledger" is already in `app.js` under Live verification)
- `web/css/ledger.css`: your styles (already linked from `index.html`); prefix classes with `lg-`
- You may also touch `features/qr.py` (yours) to pass more detail in its rebuild context.

## The chain

Each entry:

```json
{"seq": 17, "ts": "2025-04-01T00:00:00", "kind": "transfer",
 "data": {"transfer_id": "T00001", "from": "R09", "to": "B05", "tonnes": 308.4},
 "prev": "<hash of entry 16>", "hash": "<sha256 of this entry>"}
```

- `hash = sha256(canonical JSON of {seq, ts, kind, data, prev})`. Canonical means `json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)`. Entry 0 has `prev = "0" * 64`.
- **Kinds:** `issue` (a recycler's monthly certificates, from `certificates.csv`), `transfer` (a certificate sale, `transfers.csv`; the `transfer_id` is the certificate's serial), `meter` (a signed reading, `meter_readings.csv`, including its HMAC `signature`), and, appended live, `qr_scan`, `recycler_added`, `recycler_removed`, `score` (a recycler's band changed: evidence of what the checks said, and when).
- **Genesis:** at startup, build the chain from the CSVs in a **fixed order** (sort by date, then kind, then id) with `ts` taken from the data (month → `YYYY-MM-01T00:00:00`), so the **head hash is the same on every machine and every restart**. Print it in the server log; put it in the Status section once it's stable. About 450 entries (180 issue + 211 transfer + 62 meter); leave the 2,200 e-way bills out.
- **Live entries:** listen to `@on("rebuilt")` (see `hub.py`). On `reason == "judge"`, diff the live dataset against what's already in the chain (new `transfer_id`s, new `(recycler_id, month)` claims) and append them, plus `recycler_added`. On `reason == "qr"`, append a `qr_scan` from the context (add `kg`, `material`, `code` to the context in `qr.py`). Judge mode's **DELETE** must not remove entries: append `recycler_removed`. Append-only, always. After any rebuild, append `score` entries for recyclers whose band changed.
- **Reset:** on `reason == "reset"`, rebuild the genesis chain (same head hash as at startup).
- In memory only, like everything else. Guard it with a `threading.Lock`; `rebuild()` events run in the request thread.

## Backend: `features/ledger.py`

| Route | Does |
|---|---|
| `GET /api/ledger?kind=&limit=50&before=` | `{length, head, entries}` newest first, filterable by kind |
| `GET /api/ledger/verify` | Recompute every hash and link. `{ok: true, length, head}` or `{ok: false, broken_at: seq, reason: "hash mismatch" or "prev link", expected, found}`. For `meter` entries, also check the signature with `meter.verify_reading` and report `signature_ok`. |
| `GET /api/ledger/certificate?id=T00001` | The certificate's history: issued by, every transfer, current holder |
| `POST /api/ledger/transfer {id, from, to}` | Sell a certificate. **409** if `from` isn't the current holder ("already sold to B05 on 2025-04-01, entry #N"); **404** for an unknown id or buyer. On success, append a `transfer` entry. Ledger-only: don't change `d["transfers"]` or rescore. |
| `POST /api/ledger/tamper {seq, field, value}` | **Demo only.** Change `data[field]` of an existing entry *without* re-hashing, the way someone editing the database directly would. Keep the original so it can be undone. |
| `POST /api/ledger/untamper` | Restore every tampered entry |
| `GET /api/ledger/anchor` | Stretch, see below |

Use `(status, obj)` returns for errors (see the README). Keep the route list in the module docstring like the other features.

## Page: `#/ledger`

- **Head panel:** chain length, head hash (short form, with copy), and a **Verify chain** button. Green "Intact: N entries, every hash checks out" or red "Broken at entry #N" with what was expected versus found.
- **Entries table:** seq, time, kind, a one-line summary ("R09 sold 308.4 t to Spicenest Foods (T00001)"), then `prev` and `hash` shortened (first 8 characters). A kind filter, and links to reports (`#/report/R09`, `#/brand/B05`).
- **Tamper demo panel:** pick a meter reading (or any entry), type a new value, press **Tamper**. Then Verify shows the break, and the row is highlighted red. **Undo tamper** restores it.
- **Double-sell demo panel:** pick a certificate (default `T00001`), the seller and a buyer, press **Sell**. Show the 409 refusal clearly, and the certificate's history underneath.
- Use the app's look (see `alerts.js` and `judge.js` for panels, tables and `h()`); show the `# kicker` and `page-head` like other pages.

## Stretch: anchor the head on a public blockchain

A hash chain on our own server can still be rewritten *by us* (recompute every hash). Publishing the head hash somewhere we don't control closes that gap.
- Simplest: **OpenTimestamps** (free, no wallet, anchors into Bitcoin). Send the 32-byte head hash to a public calendar server, keep the receipt, and show "Anchored at 14:02 (Bitcoin confirmation pending, usually a few hours)". Check their docs for the calendar API before building.
- **It must work offline:** if there's no internet at the venue, show "Not anchored (offline)". Never block the page or a request on it.
- Cheaper alternative with the same idea: Deepesh can put the head hash in every alert email and Telegram message, so every recipient holds a copy. Expose a `head()` function in `ledger.py` for that; Deepesh wires it into `alerts.py` after your merge.

## Honesty (say this if a judge asks)

- The ledger proves records weren't **changed**, not that they were **true** when written. That's what the six checks are for.
- One server and a shared demo key: a real deployment would give each meter its own device key and share the chain (or its head) with the regulator and brands.

## Done when

- [x] Genesis chain built at startup; head hash identical across two restarts and after `POST /api/reset`
- [x] `GET /api/ledger/verify` says intact; after `tamper` it names the exact broken entry; after `untamper` it's intact again
- [x] A tampered meter entry also shows `signature_ok: false`
- [x] Reselling `T00001` from R09 gets a 409 naming the holder and entry; a legitimate sale by the holder appends an entry
- [x] Judge mode's Shady Plastics appends `recycler_added` + its certificates and transfers + a `score` entry; deleting it appends `recycler_removed` and removes nothing
- [x] A QR scan appends a `qr_scan` entry
- [x] `#/ledger` page: head, verify, entries table, tamper and double-sell demos; no console errors
- [ ] (Stretch) head anchored via OpenTimestamps, with an offline fallback. *Not done: we anchor on Polygon Amoy (testnet) instead, with off/offline fallbacks (see Status).*
- [ ] Merged `master` into the branch, PR opened, everyone told in the group chat. *`master` merged; the PR is opened from the compare link because `gh` isn't installed; the group chat still needs telling.*

## Status

_Balaji's Claude: keep this section current (what works, what's next, any blocker). It replaces `MEMORY.md` updates on this branch._

- 2026-12-11: brief written; stubs (`features/ledger.py`, `web/js/pages/ledger.js`, `web/css/ledger.css`, nav entry, CSS link) on `master`. Not started.
- 2026-12-11, **stage 1 done (chain core, genesis, verify)** in `features/ledger.py`:
  - Genesis built at import from `checks.load_data()`: **453 entries** (180 issue + 211 transfer + 62 meter), order (date, kind, id), `ts` from the data, every value converted to plain str/int/float first. Startup prints `[ledger] genesis: 453 entries, head 3673d66eed23eeb2`.
  - **Genesis head: `3673d66eed23eeb2f4f06c29bdd4e4c7d23b048c229b92e8aae1f383ce52f4be`**. Identical across two server starts and after `POST /api/reset`.
  - `GET /api/ledger?kind=&limit=50&before=` (newest first; 400 on an unknown kind or bad number) and `GET /api/ledger/verify` (`ok:true, length, head, signatures{checked, failed}`; on a break: `broken_at`, `reason` "hash mismatch" / "prev link", `expected`, `found`, and `signature_ok` for meter entries). Editing M0001's kwh in memory gives broken_at 345, hash mismatch, signature_ok false.
  - `head()` for alerts: the current head hash, or `""` if the chain is empty.
  - Starting band and score per recycler saved in `START_BANDS` (from `checks.run_all`) for stage 2's `score` entries.
  - Own `threading.Lock`, never `hub.LOCK`. If genesis fails, it prints the traceback and keeps an empty chain; the server and other features still start (tested).
  - Read-only towards the app: no `@on` listeners yet. Before/after diff of every existing GET route, `/api/data`, `/api/audit`, `/api/meter/verify`, a QR scan + 409 duplicate, and reset: all 20 responses identical.
- 2026-12-11, **stage 2 done (live entries, lots, double-sell, tamper, rewrite, witnesses)**. Genesis head is unchanged (`3673d66eed23eeb2…`, 453 entries).
  - **Live entries** (`@on("rebuilt")`): `judge` appends `recycler_added`, then any issue/transfer rows the chain doesn't hold yet. Shady Plastics adds 1 + 12 + 39 entries plus a `score` entry (None → CRITICAL). A second judge recycler adds only its own rows. `judge_delete` appends `recycler_removed`: nothing is removed or edited, and the removed recycler's lots become void. `qr` appends a `qr_scan` (code, material, grams, kg; `qr.py` now passes these in its rebuild context). After every rebuild except reset, a `score` entry is appended for each band change. `reset` rebuilds the genesis chain, giving the same head.
  - The listener works out all new entries before appending, so a failure appends nothing. It prints the traceback and never raises into hub. It reads `hub.STATE` before taking `_CHAIN_LOCK`, never the other way round.
  - **Certificate lots** (one transfer_id = one lot; 1 certificate = 1 t): `GET /api/ledger/certificate?id=` and `POST /api/ledger/transfer`. R09 reselling T00001 gets 409 "Refused: lot T00001 was already sold to Spicenest Foods on 2025-04-01 (ledger entry #15)". A sale by the real holder appends a `via: "ledger"` entry; ledger only, with no rescoring.
  - **Demo:** `POST /api/ledger/tamper` changes data without re-hashing: M0001 kwh → 9000 breaks the chain at #345 with `signature_ok: false`. `POST /api/ledger/rewrite` re-hashes the chain, so verify says ok, but `witness_ok: false` (the "server start log" witness no longer matches) and the meter signature still fails. `POST /api/ledger/untamper` restores everything, and the head is back to its pre-tamper value.
  - `witness(via)` is public, for alerts to record the head each time it sends one.
  - Before/after diff of every existing route, a QR scan with its 409 duplicate, a judge add/delete and a reset: all 28 responses identical.
  - **Pre-existing, not ledger:** with a judge ring recycler present, `/api/data` lists certificate rings in an order that depends on Python's hash seed (`nx.simple_cycles` in `checks.py`), so R12's ring reason text can change between runs. That's why the diff was run with `PYTHONHASHSEED=0` on both sides.
- 2026-12-11, **stage 3 part A done (Polygon Amoy anchor)**: `POST/GET /api/ledger/anchor`. The anchor is a 0-value self-transaction carrying `EPRL` + 4-byte length + 32-byte head. It is sent from a background thread, only after the chain-id check returns 80002. A confirmed anchor becomes a witness, and verify re-reads it on-chain (`chain_checked`). Genesis anchor: tx `0x41efef85e7dfbf48220f6589a1df6667215d1961ec1471d2a00bdfa40fc0c167`, block 55186452, confirmed in about 6 s from wallet `0x6fa045726eF3F0d84eb100e159517930C249b665` (https://amoy.polygonscan.com/tx/0x41efef85e7dfbf48220f6589a1df6667215d1961ec1471d2a00bdfa40fc0c167). An earlier test anchor `0x1dc0c2e5…` (block 55185421, sent before the key in `.env` was re-entered) is superseded; it shows the same wallet address. Anchors live in memory, so after a server restart press Anchor again. Rewrite → the Amoy witness fails. The anchor goes "off" when there's no valid key and "offline" when the RPC is unreachable; nothing crashes. `eth-account` is in requirements.txt (optional).
- 2026-12-11, **stage 3 part B done (the `#/ledger` page)**: head panel with Verify (green/red banner, witnesses with "checked on-chain"), public anchor panel ("off"/"offline" shown in grey), entries table (kind filter, Load older, red tampered/broken rows, "Show entry #N" jump), tamper/rewrite/undo demo, double-sell demo with lot history. It polls every 3 s, stops when you leave the page, and works at 390 px. Browser test: 37/37 passed with 0 console errors. Judge add/delete and a QR scan show up within about 3 s. The before/after diff of existing routes is identical (30 responses).
  - Anchor button tested in the browser after the key in `.env` was fixed: spinner and "waiting for block…" while pending, then an explorer link after about 4 s (tx `0x474b1c1c…`, block 55186470). The witness list shows it as "checked on-chain", and after a rewrite both witnesses turn red. Browser test 38/38 passed with 0 console errors.
- Next: open the PR into `master` and tell the group chat. Then Deepesh calls `head()` / `witness("alert email")` from alerts.

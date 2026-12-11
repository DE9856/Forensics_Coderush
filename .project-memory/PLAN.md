# Plan: finish the round-2 hackathon build (evidence ledger) and rehearse the demo
Created 2026-12-11 · Updated 2026-12-11

## Steps
- [x] 1. Judge mode, QR scanning, alerts, roles + private Telegram merged into `master` (PR #1–#4)
- [x] 2. Evidence-ledger brief `handoff/ledger.md` + stubs and nav entry on `master`; old QR brief retired (git history)
- [x] 3. Balaji built the ledger (PR #7 merged 2026-12-11): hash chain, double-sell guard, tamper/rewrite demos, Polygon Amoy anchor (testnet, optional, key only in .env); verified on master 2026-12-12
- [ ] 4. Deepesh: put the ledger head hash in alert emails/Telegram (`ledger.head()`), after step 3
- [x] 5. ~~iPhone Safari QR test~~ dropped 2026-12-11: team has no iPhone (Android tested)
- [ ] 6. Full rehearsal with real n8n: sign up roles, Connect Telegram, Judge mode, QR, ledger tamper + double-sell, reset
- [ ] 7. Deck + script (team, morning of 2026-12-12): mark working features on slide 9, add roles/Telegram, inbox, Judge-mode alert line and the ledger line; decide on the "Secure REST API" edge

## Constraints and decisions
- Ledger, not a full blockchain: hash chain in our server (no wallets, fees, public data); optional OpenTimestamps anchor of the head hash, must work offline.
- Pitch framing: "Physics catches the lie; the ledger makes sure it can't be rewritten or sold twice." The ledger proves records weren't changed, not that they were true.
- Features never edit `server.py`; shared files only via small `shared:` commits.

## Open questions
- Final-round rubric (how much polish vs robustness)
- Slide 9: blue edges for working features

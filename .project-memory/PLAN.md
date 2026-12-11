# Plan: finish the round-2 hackathon build (evidence ledger) and rehearse the demo
Created 2026-12-11 · Updated 2026-12-11

## Steps
- [x] 1. Judge mode, QR scanning, alerts, roles + private Telegram merged into `master` (PR #1–#4)
- [x] 2. Evidence-ledger brief `handoff/ledger.md` + stubs and nav entry on `master`; old QR brief retired (git history)
- [ ] 3. Balaji builds the ledger on `feature/ledger`; done when every box in `handoff/ledger.md` "Done when" is ticked and the PR is merged
- [ ] 4. Deepesh: put the ledger head hash in alert emails/Telegram (`ledger.head()`), after step 3
- [ ] 5. iPhone Safari QR test with Balaji
- [ ] 6. Full rehearsal with real n8n: sign up roles, Connect Telegram, Judge mode, QR, ledger tamper + double-sell, reset
- [ ] 7. Deck + script: mark working features on slide 9, add roles/Telegram and the ledger line

## Constraints and decisions
- Ledger, not a full blockchain: hash chain in our server (no wallets, fees, public data); optional OpenTimestamps anchor of the head hash, must work offline.
- Pitch framing: "Physics catches the lie; the ledger makes sure it can't be rewritten or sold twice." The ledger proves records weren't changed, not that they were true.
- Features never edit `server.py`; shared files only via small `shared:` commits.

## Open questions
- Final-round rubric (how much polish vs robustness)
- Slide 9: blue edges for working features

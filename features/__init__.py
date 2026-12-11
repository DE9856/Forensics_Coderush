"""Hackathon features. server.py imports every module here at startup (see hub.py for the API).

One owner per file:
    judge.py   Aravindh  judge-becomes-fraudster: POST /api/recycler, live rescoring
    qr.py      Balaji    real QR scanning: POST /api/qr/scan, live recovery ledger
    alerts.py  Deepesh   email + Telegram alerts through n8n when a recycler crosses score 30
"""

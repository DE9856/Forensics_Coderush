"""Real QR scanning (owner: Balaji). See handoff/qr-scan.md.

A phone scans a pack's QR code; the scan is recorded against the brand and the
recovery ledger on the QR ground truth page updates live.
"""
from hub import route  # noqa: F401  (add @route handlers here)

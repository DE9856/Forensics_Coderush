"""Email + Telegram alerts through n8n (owner: Deepesh). See handoff/alerts-n8n.md.

Listens for hub's "recycler_flagged" event and POSTs the audit notice to an n8n webhook,
which emails the regulator and messages the brands holding that recycler's certificates on Telegram.
"""
from hub import on, route  # noqa: F401  (add @on("recycler_flagged") and @route handlers here)

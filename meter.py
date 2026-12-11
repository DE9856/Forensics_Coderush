"""Tamper-evident meter readings (software simulation of the ESP32 idea).

Each reading is signed with HMAC-SHA256. Changing any field after signing
makes the signature check fail. A real device would hold a per-device
private key and use public-key signatures; this shared key is demo-only.
"""
import hashlib
import hmac

DEVICE_KEY = b"epr-forensics-demo-device-key"  # demo only, not a secret


def _message(recycler_id, date, kwh):
    return f"{recycler_id}|{date}|{float(kwh):.1f}".encode()


def sign_reading(recycler_id, date, kwh):
    return hmac.new(DEVICE_KEY, _message(recycler_id, date, kwh), hashlib.sha256).hexdigest()


def verify_reading(recycler_id, date, kwh, signature):
    try:
        expected = sign_reading(recycler_id, date, kwh)
    except (TypeError, ValueError):
        return False
    return hmac.compare_digest(expected, str(signature))

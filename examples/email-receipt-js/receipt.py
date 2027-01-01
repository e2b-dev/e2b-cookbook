"""Run this file inside E2B. Only the receipt leaves the sandbox."""
from datetime import datetime, timezone
from uuid import UUID

import requests


def check():
    base = "https://api.usehumanless.com/v1"
    session = requests.post(
        f"{base}/sandbox/keys?utm_source=e2b-cookbook",
        timeout=30,
        allow_redirects=False,
    )
    if session.status_code not in (200, 201):
        raise RuntimeError(f"Could not start demo (HTTP {session.status_code})")
    data = session.json()
    if data.get("sandbox") is not True:
        raise RuntimeError("Expected a demo session")
    inbox = UUID(data["starter_identity"]["identity_id"])
    headers = {"Authorization": "Bearer " + data["key"]}
    # Provision an independent identity for a worker. Never log the response or seed.
    created = requests.post(
        f"{base}/identities", headers=headers,
        json={"channels": ["email", "totp"], "ttl_seconds": 900},
        timeout=15, allow_redirects=False,
    )
    if created.status_code not in (200, 201):
        raise RuntimeError(f"Identity provisioning failed (HTTP {created.status_code})")
    worker = created.json()
    expiry = datetime.fromisoformat(worker["expires_at"].replace("Z", "+00:00"))
    if (worker["status"] != "active" or expiry <= datetime.now(timezone.utc)
            or not {"email", "totp"}.issubset(worker["channels"])
            or UUID(worker["identity_id"]) == inbox):
        raise RuntimeError("Worker identity unavailable")

    # Only the starter identity receives the synthetic challenge.
    response = requests.get(
        f"{base}/identities/{inbox}/wait",
        params={"channel": "email", "timeout": 15},
        headers=headers,
        timeout=20,
        allow_redirects=False,
    )
    message = response.json() if response.status_code == 200 else {}
    if message.get("channel") != "email" or message.get("type") != "otp":
        raise RuntimeError(f"Missing email receipt (HTTP {response.status_code})")
    print("Identity and challenge checks passed")


check()

"""Signed HTTPS client for the NetWatch dashboard API."""

from __future__ import annotations

import hashlib
import hmac
import http.client
import json
import logging
import time
import urllib.error
import urllib.request

log = logging.getLogger("netwatch.api")


class ApiError(Exception):
    pass


class Api:
    def __init__(self, server: str, api_key: str, timeout: float = 20):
        self.server = server.rstrip("/")
        self.key = api_key.encode()
        # Personal keys look like "<keyId>.<secret>"; the id tells the server whose workspace this is.
        self.key_id = api_key.split(".", 1)[0] if "." in api_key else None
        self.timeout = timeout

    def _headers(self, body: str) -> dict[str, str]:
        ts = str(int(time.time()))
        sig = hmac.new(self.key, f"{ts}.{body}".encode(), hashlib.sha256).hexdigest()
        return {
            "Content-Type": "application/json",
            "User-Agent": "netwatch-agent/1.0",
            "X-NetWatch-Timestamp": ts,
            "X-NetWatch-Signature": sig,
            **({"X-NetWatch-Key-Id": self.key_id} if self.key_id else {}),
        }

    def _request(self, method: str, path: str, payload: dict | None = None) -> dict:
        body = json.dumps(payload, separators=(",", ":")) if payload is not None else ""
        req = urllib.request.Request(
            self.server + path,
            data=body.encode() if payload is not None else None,
            method=method,
            headers=self._headers(body),
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors="replace")[:300]
            raise ApiError(f"{method} {path} -> HTTP {e.code}: {detail}") from None
        except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError, ValueError) as e:
            raise ApiError(f"{method} {path} failed: {e}") from None

    def ingest(self, payload: dict) -> dict:
        return self._request("POST", "/api/agent/ingest", payload)

    def commands(self) -> list[dict]:
        return self._request("GET", "/api/agent/commands").get("commands", [])

    def report(self, command_id: int, ok: bool, result) -> None:
        self._request("POST", "/api/agent/commands", {"id": command_id, "ok": ok, "result": result})

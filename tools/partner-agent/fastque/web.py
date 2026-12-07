"""WSGI endpoint for a Bolna mid-call tool. All calls operate on an expiring per-attempt token."""
from contextlib import closing
import hmac
import json
import os
import sqlite3

from .campaign import voice_action
from .store import now, open_db


def application(environ, start_response):
    def reply(status, body):
        raw = json.dumps(body, ensure_ascii=False).encode()
        start_response(status, [("Content-Type", "application/json; charset=utf-8"),
                                ("Content-Length", str(len(raw))), ("Cache-Control", "no-store")])
        return [raw]

    if environ.get("PATH_INFO") != "/voice/action" or environ.get("REQUEST_METHOD") != "POST":
        return reply("404 Not Found", {"error": "Unknown endpoint."})
    secret = os.environ.get("FASTQUE_TOOL_SECRET", "").strip()
    if len(secret) < 32 or not hmac.compare_digest(environ.get("HTTP_AUTHORIZATION", "").encode(),
                                                   ("Bearer " + secret).encode()):
        return reply("403 Forbidden", {"error": "Authorization required."})
    try:
        size = int(environ.get("CONTENT_LENGTH") or "0")
        if not 0 < size <= 4096:
            raise ValueError("Request must be a small JSON object.")
        if environ.get("CONTENT_TYPE", "").split(";")[0].strip() != "application/json":
            raise ValueError("Use application/json.")
        body = json.loads(environ["wsgi.input"].read(size))
        if not isinstance(body, dict) or not all(isinstance(body.get(k), str)
              for k in ("attempt_key", "action", "value", "role")):
            raise ValueError("Provide attempt_key, action, value and role as strings.")
        with closing(open_db(os.environ.get("FASTQUE_DB", "fastque.sqlite3"))) as db:
            result = voice_action(db, body["attempt_key"], body["action"], body["value"], body["role"], now())
        return reply("200 OK", result)
    except (ValueError, UnicodeError) as exc:
        return reply("400 Bad Request", {"error": str(exc)})
    except sqlite3.Error:
        return reply("503 Service Unavailable", {"error": "Temporarily unavailable. Request human follow-up."})

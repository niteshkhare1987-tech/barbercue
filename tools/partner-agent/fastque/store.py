from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sqlite3
import unicodedata


IST = timezone(timedelta(hours=5, minutes=30), "IST")
UTC = timezone.utc


def now():
    return datetime.now(UTC)


def moment(value):
    try:
        result = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("Use an ISO 8601 date and time with an explicit offset.") from exc
    if result.tzinfo is None:
        raise ValueError("Include an explicit time zone, for example +05:30.")
    return result.astimezone(UTC)


def stamp(value):
    return value.astimezone(UTC).isoformat(timespec="seconds")


def india_time(value):
    return moment(value).astimezone(IST).strftime("%a %d %b %Y, %I:%M %p IST")


def norm(value):
    return " ".join(unicodedata.normalize("NFKC", str(value or "")).casefold().split())


@contextmanager
def write(db):
    db.execute("BEGIN IMMEDIATE")
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


def open_db(path):
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=15, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("PRAGMA journal_mode = WAL")
    db.executescript("""
        CREATE TABLE IF NOT EXISTS leads (
          id INTEGER PRIMARY KEY, identity TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
          city TEXT NOT NULL, area TEXT NOT NULL, address TEXT NOT NULL, phone TEXT NOT NULL,
          flagged INTEGER NOT NULL DEFAULT 0, rep TEXT NOT NULL DEFAULT '',
          stage TEXT NOT NULL DEFAULT 'prospect', stage_ref TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS sources (
          kind TEXT NOT NULL, source_id TEXT NOT NULL, lead_id INTEGER NOT NULL REFERENCES leads,
          locator TEXT NOT NULL, seen_at TEXT NOT NULL, PRIMARY KEY(kind, source_id)
        );
        CREATE TABLE IF NOT EXISTS permissions (
          phone TEXT NOT NULL, sender TEXT NOT NULL, caller TEXT NOT NULL, campaign TEXT NOT NULL,
          consent_ref TEXT NOT NULL, scrub_ref TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT NOT NULL,
          PRIMARY KEY(phone, sender, caller, campaign)
        );
        CREATE TABLE IF NOT EXISTS blocked (
          phone TEXT PRIMARY KEY, reason TEXT NOT NULL, at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS attempts (
          id TEXT PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES leads, phone TEXT NOT NULL,
          campaign TEXT NOT NULL, sender TEXT NOT NULL, caller TEXT NOT NULL, agent TEXT NOT NULL,
          consent_ref TEXT NOT NULL, scrub_ref TEXT NOT NULL,
          created TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, provider_id TEXT UNIQUE,
          transport TEXT NOT NULL, outcome TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '',
          role TEXT NOT NULL DEFAULT 'unknown', seconds REAL,
          UNIQUE(phone, campaign)
        );
        CREATE INDEX IF NOT EXISTS phone_lookup ON leads(phone);
        CREATE TABLE IF NOT EXISTS slots (
          id INTEGER PRIMARY KEY, city TEXT NOT NULL, rep TEXT NOT NULL,
          starts TEXT NOT NULL, attempt_id TEXT UNIQUE REFERENCES attempts, UNIQUE(rep, starts)
        );
        CREATE TABLE IF NOT EXISTS offers (
          attempt_id TEXT NOT NULL REFERENCES attempts, slot_id INTEGER NOT NULL REFERENCES slots,
          PRIMARY KEY(attempt_id,slot_id)
        );
    """)
    return db

import csv
import hashlib
import json
import math
from pathlib import Path
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from .store import norm, now, stamp, write


OSM = "https://overpass-api.de/api/interpreter"
OSM_CREDIT = "© OpenStreetMap contributors · ODbL · https://www.openstreetmap.org/copyright"


def mobile(value):
    raw = str(value or "").strip().lstrip("'")
    if not re.fullmatch(r"[+0-9() -]+", raw):
        return ""
    digits = re.sub(r"[^0-9]", "", raw)
    if digits.startswith("0091") and len(digits) == 14:
        digits = digits[4:]
    elif digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    elif digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    return "+91" + digits if re.fullmatch(r"[6-9][0-9]{9}", digits) else ""


def upsert(db, *, name, city, area="", address="", phone="", kind, source_id, locator,
           rep="", flagged=False, stage="prospect", stage_ref=""):
    name, city, area = (str(v or "").strip() for v in (name, city, area))
    if not name or not city or not source_id:
        raise ValueError("Each lead needs a salon, city and source identifier.")
    identity = json.dumps([norm(city), norm(name), norm(area), norm(address)], ensure_ascii=False)
    known = db.execute("SELECT lead_id FROM sources WHERE kind=? AND source_id=?",
                       (kind, source_id)).fetchone()
    lead = db.execute("SELECT * FROM leads WHERE id=?" if known else
                      "SELECT * FROM leads WHERE identity=?", (known[0] if known else identity,)).fetchone()
    if lead:
        lid = lead["id"]
        conflict = bool(phone and lead["phone"] and phone != lead["phone"])
        if known and lead["identity"] != identity:
            conflict = True
        db.execute("""UPDATE leads SET phone=CASE WHEN phone='' THEN ? ELSE phone END,
                      flagged=MAX(flagged,?), rep=CASE WHEN rep='' THEN ? ELSE rep END
                      WHERE id=?""", (phone, int(flagged or conflict), rep, lid))
    else:
        lid = db.execute("""INSERT INTO leads(identity,name,city,area,address,phone,flagged,rep)
                            VALUES(?,?,?,?,?,?,?,?)""",
                         (identity, name, city, area, str(address or "").strip(), phone, int(flagged), rep)).lastrowid
    if stage in {"listed", "activated"} and stage_ref:
        db.execute("""UPDATE leads SET stage=?,stage_ref=? WHERE id=? AND stage<>'activated'""",
                   (stage, stage_ref, lid))
    db.execute("""INSERT INTO sources VALUES(?,?,?,?,?)
                  ON CONFLICT(kind,source_id) DO UPDATE SET locator=excluded.locator,seen_at=excluded.seen_at""",
               (kind, source_id, lid, str(locator or ""), stamp(now())))
    return lid


def csv_rows(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f)


def workbook_rows(path):
    try:
        from openpyxl import load_workbook
    except ImportError as exc:
        raise ValueError("Excel imports require openpyxl. Install requirements-excel.txt or use CSV.") from exc
    book = load_workbook(path, read_only=False, data_only=True)
    try:
        if "Salons" not in book.sheetnames:
            raise ValueError("The workbook needs a Salons sheet. Generic input can use the CSV template.")
        rows = iter(book["Salons"].iter_rows())
        for _ in range(30):
            row = next(rows, ())
            headers = [norm(c.value) for c in row]
            if "salon name" in headers and "primary public mobile" in headers:
                break
        else:
            raise ValueError("Could not locate the Greater Noida workbook column headers.")
        if "lead id" not in headers:
            raise ValueError("The Salons sheet needs a Lead ID column next to Salon Name.")
        for row in rows:
            fields = {k: cell for k, cell in zip(headers, row) if k}
            if not fields["salon name"].value or not fields["lead id"].value:
                continue
            def val(key):
                return fields[key].value if key in fields else ""
            listing = fields.get("source listing")
            link = listing.hyperlink.target if listing and listing.hyperlink else val("source listing")
            yield dict(name=val("salon name"), city=val("city"), area=val("locality / route cluster"),
                       address=val("full address as publicly listed"), phone=val("primary public mobile"),
                       source_id=val("lead id"), source_url=link,
                       shared=val("shared public number"), rep=val("sales representative"))
    finally:
        book.close()


def import_leads(db, path, namespace):
    if not namespace.strip():
        raise ValueError("Use a stable source name such as fastque-crm or gn-dec-2026.")
    workbook = Path(path).suffix.lower() == ".xlsx"
    rows = workbook_rows(path) if workbook else csv_rows(path)
    count = 0
    with write(db):
        for row in rows:
            name, city, area = (row.get(k) or "" for k in ("name", "city", "area"))
            if not name and not any(row.values()):
                continue
            address = row.get("address") or ""
            fallback_id = hashlib.sha256(json.dumps([norm(x) for x in (name, city, area, address)]).encode()).hexdigest()
            shared = norm(row.get("shared"))
            stage = norm(row.get("stage")) or "prospect"
            if stage not in {"prospect", "listed", "activated"}:
                raise ValueError(f"Unknown CRM stage in row {count + 1}.")
            if stage != "prospect" and not (row.get("stage_ref") or "").strip():
                raise ValueError("Partner records need a listing ID or first activity reference.")
            upsert(db, name=name, city=city, area=area, address=address, phone=mobile(row.get("phone")),
                   kind=namespace, source_id=str(row.get("source_id") or fallback_id),
                   locator=row.get("source_url") or str(Path(path).name),
                   rep=str(row.get("rep") or "").strip(), flagged=bool(shared and shared not in
                        {"no", "false", "n", "0", "unique", "none", "no shared number"}),
                   stage=stage, stage_ref=row.get("stage_ref") or "")
            count += 1
    return count


def osm_rows(payload):
    if "elements" not in payload or payload.get("remark"):
        raise ValueError("Overpass returned an incomplete result. Retry later or use a smaller area.")
    for element in payload["elements"]:
        tags = element.get("tags", {})
        if not tags.get("name"):
            continue
        ref = f"{element['type']}/{element['id']}"
        raw = str(tags.get("contact:mobile") or tags.get("mobile") or
                  tags.get("contact:phone") or tags.get("phone") or "")
        numbers = {m for item in raw.split(";") if (m := mobile(item))}
        yield dict(kind="openstreetmap", source_id=ref, locator=f"https://www.openstreetmap.org/{ref}",
                   name=tags["name"], area=tags.get("addr:suburb") or tags.get("addr:street") or "",
                   address=" ".join(x for x in (tags.get("addr:housenumber"), tags.get("addr:street")) if x),
                   phone=next(iter(numbers)) if len(numbers) == 1 else "", flagged=len(numbers) > 1)


def discover(db, city, bounds, limit=250):
    if len(bounds) != 4 or not all(math.isfinite(x) for x in bounds):
        raise ValueError("Enter south west north east in decimal degrees.")
    s, w, n, e = bounds
    if not (-90 <= s < n <= 90 and -180 <= w < e <= 180 and n - s <= 1 and e - w <= 1):
        raise ValueError("Use an ordered local bounding box up to one degree on each axis.")
    if not 1 <= limit <= 1000:
        raise ValueError("Search limit must be from 1 to 1000.")
    box = ",".join(str(x) for x in bounds)
    query = f'[out:json][timeout:25];nwr["shop"~"^(hairdresser|beauty)$"]["name"]({box});out tags {limit};'
    request = Request(OSM, data=urlencode({"data": query}).encode(),
                      headers={"User-Agent": "FastQue-Partner-Discovery/1.0 (+https://fastque.com)"})
    with urlopen(request, timeout=40) as response:
        payload = json.load(response)
    with write(db):
        return sum(1 for item in osm_rows(payload) if upsert(db, city=city, **item))

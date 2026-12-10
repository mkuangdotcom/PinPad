"""Rebuild the compact R5 inputs from the three public GTFS archives pinned by the atlas."""
import csv
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "atlas/public/assets/morning-inputs"


def normalize(source, destination, category):
    def rows(table):
        name = table + ".txt"
        if name not in source.namelist():
            return []
        with source.open(name) as file:
            return list(csv.DictReader(io.TextIOWrapper(file, encoding="utf-8-sig")))

    routes = [r for r in rows("routes") if r.get("status", "valid") == "valid"
              and not (category == "rapid-bus-kl" and r["route_id"] == "B1000")]
    route_ids = {r["route_id"] for r in routes}
    stops = {s["stop_id"]: s for s in rows("stops") if s.get("status", "valid") == "valid"}
    stop_times = rows("stop_times")
    counts = {}
    for s in stop_times:
        counts[s["trip_id"]] = counts.get(s["trip_id"], 0) + 1
    trips = [t for t in rows("trips") if t["route_id"] in route_ids and counts.get(t["trip_id"], 0) >= 2]
    trip_ids = {t["trip_id"] for t in trips}
    stop_times = [s for s in stop_times if s["trip_id"] in trip_ids]
    used = {s["stop_id"] for s in stop_times}
    if used - stops.keys():
        raise ValueError("Stop times reference missing stops")
    agency = rows("agency")
    for a in agency:
        a["agency_id"] = a.get("agency_id") or category
    for r in routes:
        r["agency_id"] = r.get("agency_id") or agency[0]["agency_id"]

    def write(table, fields, data):
        if not data:
            return
        text = io.StringIO()
        writer = csv.DictWriter(text, fields.split(), extrasaction="ignore", lineterminator="\n")
        writer.writeheader()
        writer.writerows(data)
        entry = zipfile.ZipInfo(table + ".txt", (2026, 12, 9, 0, 0, 0))
        destination.writestr(entry, text.getvalue().encode(), compress_type=zipfile.ZIP_DEFLATED)

    write("agency", "agency_id agency_name agency_url agency_timezone", agency)
    write("routes", "route_id agency_id route_short_name route_long_name route_type", routes)
    write("trips", "route_id service_id trip_id direction_id", trips)
    write("stops", "stop_id stop_name stop_lat stop_lon", [s for k, s in stops.items() if k in used])
    write("calendar", "service_id monday tuesday wednesday thursday friday saturday sunday start_date end_date", rows("calendar"))
    write("calendar_dates", "service_id date exception_type", rows("calendar_dates"))
    write("stop_times", "trip_id arrival_time departure_time stop_id stop_sequence pickup_type drop_off_type", stop_times)
    frequencies = [f for f in rows("frequencies") if f["trip_id"] in trip_ids]
    if any(f.get("exact_times") not in (None, "", "0") for f in frequencies):
        raise ValueError("Review exact-time frequency entries before updating this locked pilot")
    write("frequencies", "trip_id start_time end_time headway_secs exact_times", frequencies)
    if rows("transfers"):
        raise ValueError("This input now has explicit transfer rules. Preserve and validate them before updating.")


if __name__ == "__main__":
    provenance = json.loads((ROOT / "atlas/public/assets/network.json").read_text())["provenance"]
    if provenance["serviceDate"] != "2026-12-09":
        raise ValueError("Use the agreed 9 December source manifest for this pilot")
    for feed in provenance["feeds"]:
        name = feed["category"]
        data = (Path(sys.argv[1]) / (name + ".zip")).read_bytes()
        if hashlib.sha256(data).hexdigest() != feed["sha256"]:
            raise ValueError("Source hash mismatch for " + name)
        with zipfile.ZipFile(io.BytesIO(data)) as src:
            buffer = io.BytesIO()
            with zipfile.ZipFile(buffer, "w") as out:
                normalize(src, out, name)
            (OUT / (name + ".zip")).write_bytes(buffer.getvalue())

"""Refresh Atlas's reviewed DBKL public housing programme locations."""

import argparse
from datetime import datetime, timezone
from io import BytesIO
import json
import os
from pathlib import Path
import posixpath
import re
import sys
from tempfile import NamedTemporaryFile
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.request import urlopen
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile


WORKBOOK_URL = (
    "https://archive.data.gov.my/data/dataset/193d6696-4a17-4da2-b04e-11494cade53a/"
    "resource/d7381354-8195-4642-b7dc-c0c15ecddf10/download/senarai-ppr-pa-sewa-jual.xlsx"
)
LOCAL_PLAN = (
    "https://ppkl.dbkl.gov.my/wp-content/uploads/2025/06/"
    "JILID-2_-STRATEGI-PERANCANGAN-DAN-CADANGAN-PELAKSANAAN.pdf#page=169"
)
HILIRAN_UPDATE = (
    "https://www.dbkl.gov.my/berita-acara/"
    "dbkl-peruntuk-rm42-juta-bagi-penyelenggaraan-ppr-hiliran-ampang-"
    "perkasa-kemudahan-dan-kesejahteraan-penduduk"
)
PLAN_RATE = "PPR scheme rate, 2023"
# These development-scale pins and rate references are reviewed in docs/data/dbkl-housing.md.
DEVELOPMENTS = (
    ("dbkl-hiliran-ampang", "PPR Hiliran Ampang", "Ampang Hilir", 3.15175, 101.74646,
     HILIRAN_UPDATE, "DBKL rate, Dec 2026"),
    ("dbkl-desa-tun-razak", "PPR Desa Tun Razak", "Desa Tun Razak", 3.07872, 101.71618,
     LOCAL_PLAN, PLAN_RATE),
    ("dbkl-taman-mulia", "PPR Taman Mulia", "Bandar Tun Razak", 3.09041, 101.71387,
     LOCAL_PLAN, PLAN_RATE),
    ("dbkl-seri-cempaka", "PPR Seri Cempaka", "Pantai Dalam", 3.10030, 101.67400,
     LOCAL_PLAN, PLAN_RATE),
)

MAX_BYTES = 2 * 1024 * 1024
DOWNLOAD_TIMEOUT = 15
RETRY_DELAYS = (2, 5, None)
SHEET = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
OFFICE_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PACKAGE_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
WORKSHEET_REL_TYPE = OFFICE_REL[1:-1] + "/worksheet"
HEADER_CATEGORY = "KATEGORI"
HEADER_NAME = "NAMA KAWASAN PERUMAHAN"
RENTAL_CATEGORY = "SEWA DAN JUAL"
TEMPORARY_FAILURE_EXIT = 75


class ArchiveUnavailable(OSError):
    """The workbook download exhausted its retries after a transient failure."""


def is_transient_download_error(error):
    if isinstance(error, HTTPError):
        return error.code in {408, 500, 502, 503, 504} and not error.headers.get("Retry-After")
    reason = error.reason if isinstance(error, URLError) else error
    return isinstance(reason, (TimeoutError, ConnectionResetError, ConnectionAbortedError))


def download_workbook():
    for delay in RETRY_DELAYS:
        try:
            with urlopen(WORKBOOK_URL, timeout=DOWNLOAD_TIMEOUT) as response:
                data = response.read(MAX_BYTES + 1)
            break
        except OSError as error:
            if isinstance(error, HTTPError):
                error.close()
            if not is_transient_download_error(error):
                raise
            if delay is None:
                raise ArchiveUnavailable(str(error)) from error
            print(f"DBKL archive download failed ({error}). Retrying in {delay}s.", file=sys.stderr)
            sleep(delay)
    if len(data) > MAX_BYTES:
        raise ValueError("DBKL workbook exceeds the download size limit")
    return data


def read_xml(book, path):
    if book.getinfo(path).file_size > MAX_BYTES:
        raise ValueError(f"DBKL workbook member {path} exceeds the size limit")
    return ET.fromstring(book.read(path))


def first_worksheet(book):
    workbook = read_xml(book, "xl/workbook.xml")
    sheet = workbook.find(f"{SHEET}sheets/{SHEET}sheet")
    if sheet is None:
        raise ValueError("DBKL workbook has no first worksheet")
    relations = read_xml(book, "xl/_rels/workbook.xml.rels")
    relation_id = sheet.attrib[f"{OFFICE_REL}id"]
    for relation in relations.findall(f"{PACKAGE_REL}Relationship"):
        if (
            relation.get("Id") == relation_id
            and relation.get("Type") == WORKSHEET_REL_TYPE
            and relation.get("TargetMode") != "External"
        ):
            target = relation.attrib["Target"]
            path = target.lstrip("/") if target.startswith("/") else posixpath.join("xl", target)
            return read_xml(book, posixpath.normpath(path))
    raise ValueError("DBKL workbook has no first worksheet relationship")


def cell_text(cell, shared_strings):
    kind = cell.get("t")
    if kind == "inlineStr":
        return "".join(node.text or "" for node in cell.iter(f"{SHEET}t"))
    value = cell.findtext(f"{SHEET}v", default="")
    if kind == "s":
        index = int(value)
        if not 0 <= index < len(shared_strings):
            raise ValueError("DBKL workbook contains an invalid shared string index")
        return shared_strings[index]
    return value


def catalogue_rows(data):
    with ZipFile(BytesIO(data)) as book:
        worksheet = first_worksheet(book)
        shared_strings = []
        if "xl/sharedStrings.xml" in book.namelist():
            shared = read_xml(book, "xl/sharedStrings.xml")
            for item in shared.findall(f"{SHEET}si"):
                shared_strings.append("".join(node.text or "" for node in item.iter(f"{SHEET}t")))

    for row in worksheet.findall(f"{SHEET}sheetData/{SHEET}row"):
        values = {}
        for cell in row.findall(f"{SHEET}c"):
            reference = cell.attrib["r"]
            match = re.fullmatch(r"([A-Z]+)[1-9][0-9]*", reference)
            if match is None or match[1] in values:
                raise ValueError(f"DBKL workbook has an invalid cell reference {reference!r}")
            values[match[1]] = " ".join(cell_text(cell, shared_strings).upper().split())
        yield values


def build_snapshot(data, developments=DEVELOPMENTS):
    rows = iter(catalogue_rows(data))
    for row in rows:
        categories = [column for column, value in row.items() if value == HEADER_CATEGORY]
        names = [column for column, value in row.items() if value == HEADER_NAME]
        if len(categories) == len(names) == 1:
            category_column, name_column = categories[0], names[0]
            break
    else:
        raise ValueError("DBKL workbook is missing its expected catalogue headers")

    expected_names = {development[1].upper() for development in developments}
    matched = set()
    for row in rows:
        name = row.get(name_column)
        if name in expected_names:
            if name in matched:
                raise ValueError(f"DBKL workbook has a duplicate row for {name}")
            if row.get(category_column) != RENTAL_CATEGORY:
                raise ValueError(f"DBKL rental category changed for {name}")
            matched.add(name)
    if missing := expected_names - matched:
        raise ValueError(f"DBKL workbook is missing reviewed developments: {', '.join(sorted(missing))}")

    return {
        "schemaVersion": 1,
        "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "homes": [
            {
                "id": identifier,
                "name": name,
                "area": area,
                "type": "Public housing",
                "price": 124,
                "lat": lat,
                "lng": lng,
                "source": {"name": "DBKL", "url": source},
                "kind": "programme",
                "priceBasis": price_basis,
                "locationPrecision": "development",
            }
            for identifier, name, area, lat, lng, source, price_basis in developments
        ],
    }


def write_snapshot(path, snapshot):
    path.parent.mkdir(parents=True, exist_ok=True)
    output = NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False)
    temporary = Path(output.name)
    try:
        with output:
            json.dump(snapshot, output, ensure_ascii=False, indent=2)
            output.write("\n")
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        snapshot = build_snapshot(download_workbook())
        write_snapshot(args.output, snapshot)
    except ArchiveUnavailable as error:
        parser.exit(TEMPORARY_FAILURE_EXIT, f"DBKL archive unavailable after retries: {error}\n")
    except (OSError, ValueError, KeyError, BadZipFile, ET.ParseError) as error:
        parser.exit(1, f"DBKL catalogue refresh failed: {error}\n")
    print(f"Checked DBKL catalogue for {len(snapshot['homes'])} programmes.")


if __name__ == "__main__":
    main()

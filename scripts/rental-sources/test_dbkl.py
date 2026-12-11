from datetime import datetime, timezone
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest import TestCase, mock
from xml.sax.saxutils import escape
from zipfile import ZipFile

import dbkl


DEVELOPMENT = (
    "dbkl-example", "PPR Example", "Example district", 3.1, 101.7,
    "https://example.org/ppr-example", "Fictional programme rate",
)


def workbook(rows):
    sheet_ns = dbkl.SHEET[1:-1]
    office_ns = dbkl.OFFICE_REL[1:-1]
    package_ns = dbkl.PACKAGE_REL[1:-1]
    contents = []
    for number, entries in enumerate(rows, start=1):
        cells = []
        for column, value in entries.items():
            reference = f"{column}{number}"
            if isinstance(value, int):
                cells.append(f'<c r="{reference}" t="s"><v>{value}</v></c>')
            else:
                cells.append(f'<c r="{reference}" t="inlineStr"><is><t>{escape(value)}</t></is></c>')
        contents.append(f'<row r="{number}">{"".join(cells)}</row>')

    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        archive.writestr(
            "xl/workbook.xml",
            f'<workbook xmlns="{sheet_ns}" xmlns:r="{office_ns}"><sheets>'
            '<sheet name="Fictional housing" sheetId="1" r:id="rId1"/>'
            '</sheets></workbook>',
        )
        archive.writestr(
            "xl/_rels/workbook.xml.rels",
            f'<Relationships xmlns="{package_ns}"><Relationship Id="rId1" '
            f'Type="{office_ns}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
        )
        archive.writestr(
            "xl/worksheets/sheet2.xml",
            f'<worksheet xmlns="{sheet_ns}"><sheetData>{"".join(contents)}</sheetData></worksheet>',
        )
        archive.writestr(
            "xl/sharedStrings.xml",
            f'<sst xmlns="{sheet_ns}"><si><r><t>PPR </t></r><r><t>Example</t></r></si></sst>',
        )
    return buffer.getvalue()


HEADER = {"A": "Nama Kawasan Perumahan", "F": " kategori "}
PROGRAMME = {"A": 0, "F": " sewa   dan jual ", "G": "Fictional private field"}


class DbklTest(TestCase):
    def test_imports_only_reviewed_programme_fields(self):
        data = workbook([{"B": "Fictional housing"}, HEADER, PROGRAMME, {"A": "PPR Other", "F": "SEWA"}])
        snapshot = dbkl.build_snapshot(data, [DEVELOPMENT])

        self.assertEqual(snapshot["schemaVersion"], 1)
        self.assertEqual(datetime.fromisoformat(snapshot["checkedAt"].replace("Z", "+00:00")).tzinfo,
                         timezone.utc)
        self.assertEqual(snapshot["homes"], [{
            "id": "dbkl-example",
            "name": "PPR Example",
            "area": "Example district",
            "type": "Public housing",
            "price": 124,
            "lat": 3.1,
            "lng": 101.7,
            "source": {"name": "DBKL", "url": "https://example.org/ppr-example"},
            "kind": "programme",
            "priceBasis": "Fictional programme rate",
            "locationPrecision": "development",
        }])

    def test_rejects_catalogue_changes(self):
        cases = [
            ([PROGRAMME], "expected catalogue headers"),
            ([HEADER, {"A": "PPR Other", "F": "SEWA"}], "missing reviewed developments"),
            ([HEADER, {"A": 0, "F": "JUAL"}], "rental category changed"),
            ([HEADER, PROGRAMME, PROGRAMME], "duplicate row"),
            ([HEADER, {"A": -1, "F": "SEWA DAN JUAL"}], "invalid shared string index"),
        ]
        for rows, error in cases:
            with self.subTest(error=error), self.assertRaisesRegex(ValueError, error):
                dbkl.build_snapshot(workbook(rows), [DEVELOPMENT])

    def test_failed_refresh_preserves_existing_snapshot(self):
        with TemporaryDirectory() as directory:
            output = Path(directory, "snapshot.json")
            dbkl.write_snapshot(output, {"value": "previous snapshot"})
            with (
                mock.patch.object(sys, "argv", ["dbkl.py", "--output", str(output)]),
                mock.patch.object(dbkl, "download_workbook", return_value=b"invalid workbook"),
                mock.patch.object(sys, "stderr"),
                self.assertRaises(SystemExit) as error,
            ):
                dbkl.main()
            self.assertEqual(error.exception.code, 1)
            self.assertEqual(json.loads(output.read_text()), {"value": "previous snapshot"})
            self.assertEqual(list(output.parent.iterdir()), [output])

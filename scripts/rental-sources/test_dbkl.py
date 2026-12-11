from datetime import datetime, timezone
from email.message import Message
from io import BytesIO, StringIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest import TestCase, mock
from urllib.error import HTTPError, URLError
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
    def test_recovers_from_transient_download_errors(self):
        errors = [
            URLError(TimeoutError("timed out")),
            HTTPError(dbkl.WORKBOOK_URL, 503, "Service Unavailable", Message(), None),
        ]
        with (
            mock.patch.object(dbkl, "urlopen", side_effect=[*errors, BytesIO(b"workbook")]) as open_url,
            mock.patch.object(dbkl, "sleep") as sleep,
            mock.patch.object(sys, "stderr"),
        ):
            self.assertEqual(dbkl.download_workbook(), b"workbook")
        self.assertEqual(open_url.call_count, 3)
        open_url.assert_called_with(dbkl.WORKBOOK_URL, timeout=15)
        self.assertEqual(sleep.call_args_list, [mock.call(2), mock.call(5)])

    def test_exhausted_timeouts_exit_75_and_preserve_existing_snapshot(self):
        with TemporaryDirectory() as directory:
            output = Path(directory, "snapshot.json")
            dbkl.write_snapshot(output, {"value": "previous snapshot"})
            with (
                mock.patch.object(sys, "argv", ["dbkl.py", "--output", str(output)]),
                mock.patch.object(dbkl, "urlopen", side_effect=URLError(TimeoutError("timed out"))) as open_url,
                mock.patch.object(dbkl, "sleep") as sleep,
                mock.patch.object(sys, "stderr", new_callable=StringIO) as stderr,
                self.assertRaises(SystemExit) as error,
            ):
                dbkl.main()
            self.assertEqual(error.exception.code, 75)
            self.assertIn("DBKL archive unavailable after retries", stderr.getvalue())
            self.assertEqual(open_url.call_count, 3)
            self.assertEqual(sleep.call_count, 2)
            self.assertEqual(json.loads(output.read_text()), {"value": "previous snapshot"})

    def test_access_denials_and_retry_after_responses_exit_1_without_retry(self):
        retry_after = Message()
        retry_after["Retry-After"] = "60"
        for code, headers in [(403, Message()), (429, Message()), (503, retry_after)]:
            error = HTTPError(dbkl.WORKBOOK_URL, code, "HTTP error", headers, None)
            with (
                self.subTest(code=code),
                mock.patch.object(sys, "argv", ["dbkl.py", "--output", "unused.json"]),
                mock.patch.object(dbkl, "urlopen", side_effect=error) as open_url,
                mock.patch.object(dbkl, "sleep") as sleep,
                mock.patch.object(sys, "stderr"),
                self.assertRaises(SystemExit) as exit_error,
            ):
                dbkl.main()
            self.assertEqual(exit_error.exception.code, 1)
            open_url.assert_called_once()
            sleep.assert_not_called()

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

"""Independently reopen real in-app downloads, using frozen fixture mathematics."""

import io
import json
import subprocess
from pathlib import Path
from zipfile import ZipFile

from PIL import Image
from pypdf import PdfReader
from pypdf.generic import ContentStream

ROOT = Path(__file__).resolve().parents[2]
DOWNLOADS = ROOT / "tests/e2e/pdf-downloads"
OUT = ROOT / "artifacts/pdf"
PT = 72 / 25.4


def check_pdf(value, size, fills):
    document = PdfReader(io.BytesIO(value), strict=True)
    assert len(document.pages) == 1
    page = document.pages[0]
    assert not page.images
    assert abs(float(page.mediabox.width) / PT - size[0]) < 1e-8
    assert abs(float(page.mediabox.height) / PT - size[1]) < 1e-8
    operations = ContentStream(page.get_contents(), document).operations
    assert sum(operator == b"f*" for _, operator in operations) == fills
    return page, operations


page, operations = check_pdf((DOWNLOADS / "main.pdf").read_bytes(), (6, 5.08), 2)
colours = [tuple(float(v) for v in args) for args, op in operations if op == b"rg"]
assert len(colours) == 2
for colour, expected in zip(colours, [(142, 225, 191), (229, 188, 116)]):
    assert (
        max(abs(actual * 255 - target) for actual, target in zip(colour, expected))
        < 1e-8
    )
assert [float(state["/ca"]) for state in page["/Resources"]["/ExtGState"].values()] == [
    1,
    0.5,
]
page, operations = check_pdf((DOWNLOADS / "hidden.pdf").read_bytes(), (7.08, 7.08), 1)
assert all(
    float(state["/ca"]) == 1 for state in page["/Resources"]["/ExtGState"].values()
)
page, operations = check_pdf((DOWNLOADS / "fit.pdf").read_bytes(), (297, 210), 1)
assert "Scale 4750.0000% - Fit to page" in page.extract_text()
matrix = next(args for args, op in operations if op == b"cm")
assert abs(float(matrix[0]) / PT - 47.5) < 1e-8
page, operations = check_pdf((DOWNLOADS / "outlines.pdf").read_bytes(), (10.2, 10.2), 0)
assert any(op == b"S" for _, op in operations)
assert any(op == b"w" and abs(float(args[0]) - 0.2) < 1e-10 for args, op in operations)
page, operations = check_pdf((DOWNLOADS / "copy.pdf").read_bytes(), (8, 8), 1)
assert sum(op == b"h" for _, op in operations) == 2
with ZipFile(DOWNLOADS / "grouped.zip") as archive:
    assert sorted(archive.namelist()) == ["board.pdf", "report.json"]
    report = json.loads(archive.read("report.json"))
    assert [file["state"] for file in report["files"]] == ["selected", "hidden"]
    assert report["options"]["pdf"]["scale"] == "fit"
    assert archive.read("board.pdf") == (DOWNLOADS / "fit.pdf").read_bytes()
with ZipFile(DOWNLOADS / "individual.zip") as archive:
    assert len(archive.namelist()) == 3
    report = json.loads(archive.read("report.json"))
    assert [file["state"] for file in report["files"]] == ["selected", "selected"]
    assert report["options"]["pdf"]["scale"] == "actual"
    for record, expected in zip(report["files"], [(6, 4), (5.08, 5.08)]):
        check_pdf(archive.read(record["output"]), expected, 1)
# A real copied-layer download retains the ring's 48 mm² topology; no Gerber source regeneration is involved.
OUT.mkdir(parents=True, exist_ok=True)
subprocess.run(
    [
        "pdftoppm",
        "-r",
        "635",
        "-png",
        "-singlefile",
        str(DOWNLOADS / "copy.pdf"),
        str(OUT / "native-copy"),
    ],
    check=True,
    capture_output=True,
)
image = Image.open(OUT / "native-copy.png").convert("RGB")
assert image.getpixel((25, 25)) == (0, 0, 0)
assert image.getpixel((100, 100)) == (255, 255, 255)
print(
    "PASS: native main/hidden/fit/outlines/copied-layer PDFs and individual/grouped ZIPs independently reopened"
)

"""Independently verify black-only print modes from actual modal/Worker downloads."""

import io
import json
import subprocess
from pathlib import Path
from zipfile import ZipFile

from PIL import Image
from pypdf import PdfReader
from pypdf.generic import ContentStream

ROOT = Path(__file__).resolve().parents[2]
DOWNLOADS = ROOT / "tests/e2e/pdf-modal-downloads"
OUT = ROOT / "artifacts/pdf-modal"
PT = 72 / 25.4


def verify(data, mode):
    document = PdfReader(io.BytesIO(data), strict=True)
    assert len(document.pages) == 1
    page = document.pages[0]
    # Approved F004 ring bounds are 8×8 mm; a 0.2 mm outline adds 0.1 mm per side, plus 1 mm margins.
    expected = 10.2 if mode == "outlines" else 10
    assert abs(float(page.mediabox.width) / PT - expected) < 1e-8
    assert abs(float(page.mediabox.height) / PT - expected) < 1e-8
    assert not page.images
    operations = ContentStream(page.get_contents(), document).operations
    assert sum(op == b"h" for _, op in operations) == 2
    for values, op in operations:
        if op in [b"rg", b"RG"]:
            assert all(float(value) == 0 for value in values), "PDF paint must be black"
    assert all(
        float(state["/ca"]) == 1 and float(state["/CA"]) == 1
        for state in page["/Resources"]["/ExtGState"].values()
    )
    assert any(op == b"S" for _, op in operations) == (mode == "outlines")
    assert any(op == b"f*" for _, op in operations) == (mode == "artwork")
    return page


for name, mode in [
    ("outlines", "outlines"),
    ("hidden", "outlines"),
    ("filled", "artwork"),
]:
    verify((DOWNLOADS / f"{name}.pdf").read_bytes(), mode)
for name in ["grouped", "individual"]:
    with ZipFile(DOWNLOADS / f"{name}.zip") as archive:
        report = json.loads(archive.read("report.json"))
        assert report["options"]["pdf"]["appearance"] == "black"
        assert report["options"]["pdf"]["mode"] == "outlines"
        assert report["options"]["arrangement"] == name
        assert [file["state"] for file in report["files"]] == ["selected"]
        assert len(archive.namelist()) == 2
        verify(archive.read(report["files"][0]["output"]), "outlines")
OUT.mkdir(parents=True, exist_ok=True)
for name in ["outlines", "filled"]:
    subprocess.run(
        [
            "pdftoppm",
            "-r",
            "635",
            "-png",
            "-singlefile",
            str(DOWNLOADS / f"{name}.pdf"),
            str(OUT / name),
        ],
        check=True,
        capture_output=True,
    )
    image = Image.open(OUT / f"{name}.png").convert("RGB")
    # Sample comfortably inside F004 material/hole, not on an antialiased stroke or page edge.
    assert image.getpixel((50, 50)) == (
        (255, 255, 255) if name == "outlines" else (0, 0, 0)
    )
    assert image.getpixel((125, 125)) == (255, 255, 255)
print(
    "PASS: five native modal PDF/ZIP downloads; opaque black, two closed boundaries, no fill in outline mode"
)

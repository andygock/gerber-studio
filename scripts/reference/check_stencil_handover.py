"""Unrelated readback of report/artwork exports against the frozen analytical grid reference."""

import csv
import io
import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET
from zipfile import ZipFile
import ezdxf
from ezdxf.math import bulge_to_arc
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[2]
DIR = ROOT / "artifacts/stencil-handover"
truth = json.loads(
    (ROOT / "tests/fixtures/stencil-grid/manifest.json").read_text(encoding="utf-8")
)
expected = 96 + truth["areaMm2"]


def dxf_read(data, scale=1, count=7, area=expected, expected_perimeter=None):
    doc = ezdxf.read(io.StringIO(data))
    audit = doc.audit()
    assert not audit.errors and not audit.fixes
    assert doc.units == (4 if scale == 1 else 1)
    entities = list(doc.modelspace())
    assert len(entities) == count
    measured = 0
    perimeter = 0
    for e in entities:
        assert e.dxftype() == "LWPOLYLINE" and e.closed
        vs = list(e.get_points("xyb"))
        for a, b in zip(vs, vs[1:] + vs[:1]):
            measured += (a[0] * b[1] - b[0] * a[1]) / 2
            if a[2]:
                r = bulge_to_arc(a[:2], b[:2], a[2])[3]
                t = 4 * math.atan(a[2])
                measured += r * r * (t - math.sin(t)) / 2
                perimeter += abs(r * t)
            else:
                perimeter += math.hypot(b[0] - a[0], b[1] - a[1])
    assert abs(measured * scale**2 - area) < 0.0002, (measured * scale**2, area)
    if count == 7:
        assert (
            abs(
                perimeter * scale
                - (
                    expected_perimeter
                    if expected_perimeter is not None
                    else truth["perimeterMm"] + 40
                )
            )
            < 0.0002
        )


for unit, scale in [("mm", 1), ("in", 25.4)]:
    dxf_read((DIR / f"modified-{unit}.dxf").read_text(encoding="utf-8"), scale)
rows = list(csv.DictReader((DIR / "report.csv").open(encoding="utf-8-sig", newline="")))
targets = [r for r in rows if r["record"] == "target"]
assert len(targets) == 1
assert abs(float(targets[0]["after_area_mm2"]) - truth["areaMm2"]) < 0.0002
assert (
    abs(float(targets[0]["after_nominal_volume_mm3"]) - truth["areaMm2"] * 0.1)
    < 0.00002
)
assert any("Uniform foil" in r["note"] for r in rows)
pdf = PdfReader(DIR / "report.pdf")
text = "\n".join(p.extract_text() for p in pdf.pages)
for token in [
    "paste.gbr",
    "Geometry/report revision",
    "Profile Custom r1",
    "Step-region notes",
    "Uniform foil",
    "Target 0",
    "Coverage original",
]:
    assert token in text, token
assert all(abs(float(p.mediabox.width) - 595.276) < 0.01 for p in pdf.pages)
svg = ET.parse(DIR / "modified.svg").getroot()
assert svg.attrib["width"].endswith("mm") and svg.attrib["height"].endswith("mm")
for fmt in ["dxf", "svg", "gbr", "pdf"]:
    with ZipFile(DIR / f"layers-{fmt}.zip") as archive:
        members = [n for n in archive.namelist() if n.endswith("." + fmt)]
        assert len(members) == 2
        if fmt == "dxf":
            for n in members:
                dxf_read(
                    archive.read(n).decode(),
                    count=2 if "copper" in n.lower() else 7,
                    area=240 if "copper" in n.lower() else expected,
                )
        if fmt == "pdf":
            assert all(
                len(PdfReader(io.BytesIO(archive.read(n))).pages) == 1 for n in members
            )
print(
    f"PASS: mm/in DXF {expected:.12f} mm2, 7 closed loops, exact perimeter, CSV nominal volume/scope, {len(pdf.pages)} report PDF pages, SVG units and four separate-layer ZIP formats."
)

# Actual native downloads are optional inputs: preserve deterministic script-only verification too.
if (DIR / "native-modified.dxf").exists():
    # The reviewed component batch reduces the retained 96 mm2 rectangle by 20% area.
    dxf_read(
        (DIR / "native-modified.dxf").read_text(encoding="utf-8"),
        count=7,
        area=truth["areaMm2"] + 76.8,
        expected_perimeter=truth["perimeterMm"] + 40 * math.sqrt(0.8),
    )

    native = list(
        csv.DictReader(
            (DIR / "native-batch.csv").open(encoding="utf-8-sig", newline="")
        )
    )
    targets = [r for r in native if r["record"] == "target"]
    assert len(targets) == 2
    assert (
        targets[0]["assignment"] == "unassigned" and targets[0]["accepted"] == "false"
    )
    assert (
        targets[1]["component"] == "U2"
        and abs(float(targets[1]["after_area_mm2"]) - 76.8) < 0.00001
    )
    with ZipFile(DIR / "native-project.gerberstudio") as z:
        manifest = json.loads(z.read("project.json"))
        paste = manifest["layers"][0]
        assert len(paste["artworkReplacements"]) == 2
        g = json.loads(z.read(paste["geometry"]))
        assert abs(g["areaMm2"] - (truth["areaMm2"] + 76.8)) < 0.0002
        recipes = [
            json.loads(z.read(op["recipe"])) for op in paste["artworkReplacements"]
        ]
        assert recipes[0]["stencil"]["copper"][0]["geometry"]["areaMm2"] == 120
        assert recipes[1]["stencilBatch"]["accepted"] == ["1"]
        assert recipes[1]["stencilBatch"]["manufacturing"]["stepRegions"].startswith(
            "Review 0.12"
        )
    with ZipFile(DIR / "native-recipe.gsaplib") as z:
        records = json.loads(z.read("records.json"))
        template = records["entries"][0]["revisions"][0]["stencil"]
        assert (
            template["edit"]["kind"] == "grid"
            and template["profile"]["limits"]["thicknessMm"] == 0.1
        )
    print(
        "PASS actual downloads: 135.628495559215 mm2 DXF, two-row filtered-export CSV, embedded project assignments/copper/notes and portable recipe profile."
    )

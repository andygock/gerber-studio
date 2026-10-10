"""Rebuild candidates and compare independent decimal calculations; never change frozen truth."""

from decimal import Decimal, localcontext
import json
from pathlib import Path
import tempfile
import xml.etree.ElementTree as ET
from generate import build, FIXTURES

with tempfile.TemporaryDirectory(prefix="gerber-analytical-") as temp:
    output = Path(temp)
    build(output)
    for reference in (FIXTURES / "reference").glob("*-analytical.*"):
        assert reference.read_bytes() == (output / reference.name).read_bytes(), (
            f"Non-reproducible reference: {reference.name}"
        )
    for reference in (FIXTURES / "reference/generated-gerber").glob("*.gbr"):
        assert (
            reference.read_bytes() == (output / "gerber" / reference.name).read_bytes()
        ), f"Non-reproducible source: {reference.name}"

with localcontext() as context:
    context.prec = 50
    pi = Decimal("3.1415926535897932384626433832795028841971693993751")
    second_calculation = {
        "F001": pi,
        "F002": Decimal(4) * 2,
        "F003": Decimal(2) + pi / 4,
        "F004": Decimal(8) ** 2 - Decimal(4) ** 2,
        "F005": Decimal(6) * 4,
        "F006": pi * (Decimal("0.1") * Decimal("25.4")) ** 2,
    }
    analytical = json.loads(
        (FIXTURES / "reference/analytical-measurements.json").read_text()
    )
    manifest = json.loads((FIXTURES / "manifest.json").read_text())
    for fixture in manifest["fixtures"]:
        fixture_id = fixture["id"]
        if fixture_id not in second_calculation:
            continue
        expected = json.loads((FIXTURES / fixture["expected_file"]).read_text())
        assert abs(
            Decimal(str(expected["area_mm2"])) - second_calculation[fixture_id]
        ) < Decimal("1e-9")
        assert analytical[fixture_id]["bounds_mm"] == expected["bounds_mm"]
        assert analytical[fixture_id]["holes"] == expected["holes"]
        svg = ET.parse(
            FIXTURES / f"reference/{fixture_id.lower()}-analytical.svg"
        ).getroot()
        x0, y0, x1, y1 = map(Decimal, map(str, expected["bounds_mm"]))
        assert abs(Decimal(svg.attrib["width"][:-2]) - (x1 - x0)) < Decimal("1e-12")
        assert abs(Decimal(svg.attrib["height"][:-2]) - (y1 - y0)) < Decimal("1e-12")
        assert svg.attrib["width"].endswith("mm") and svg.attrib["height"].endswith(
            "mm"
        )
        print(
            f"PASS {fixture_id}: reproducible SVG/DXF; second decimal area calculation; physical SVG dimensions"
        )

alignment = json.loads((FIXTURES / "expected/a001.json").read_text())
bounds = [analytical[id]["bounds_mm"] for id in alignment["sources"]]
union = [
    min(b[0] for b in bounds),
    min(b[1] for b in bounds),
    max(b[2] for b in bounds),
    max(b[3] for b in bounds),
]
assert union == alignment["shared_world_bounds_mm"] and alignment["layer_count"] == 2
assert Decimal("1.0") * Decimal("25.4") == Decimal(
    str(alignment["alignment_point_mm"][0])
)
assert Decimal("0.5") * Decimal("25.4") == Decimal(
    str(alignment["alignment_point_mm"][1])
)
print(
    "PASS A001: archive/source identity, two layers, shared centre and union bounds; no approval implied"
)

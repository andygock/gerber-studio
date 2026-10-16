"""Unrelated physical readback; approved reference and formulas are independent of production."""

import hashlib, json, math
from pathlib import Path
import ezdxf
from ezdxf.math import bulge_to_arc

ROOT = Path(__file__).resolve().parents[2]
truth = json.loads((ROOT / "tests/fixtures/stencil-grid/manifest.json").read_text())
assert (
    hashlib.sha256(
        (ROOT / "tests/fixtures/stencil-grid/rounded-grid.dxf").read_bytes()
    ).hexdigest()
    == truth["sha256"]
)
for case in ["rounded", "target", "copper"]:
    for units, scale in [("mm", 1), ("in", 25.4)]:
        doc = ezdxf.readfile(ROOT / f"artifacts/stencil-grid/{case}-{units}.dxf")
        audit = doc.audit()
        assert not audit.errors and not audit.fixes
        assert doc.units == (4 if units == "mm" else 1)
        entities = list(doc.modelspace())
        assert len(entities) == 6
        area = 0
        perimeter = 0
        for e in entities:
            assert e.dxftype() == "LWPOLYLINE" and e.closed
            vs = list(e.get_points("xyb"))
            for a, b in zip(vs, vs[1:] + vs[:1]):
                area += (a[0] * b[1] - b[0] * a[1]) / 2
                if a[2]:
                    r = bulge_to_arc(a[:2], b[:2], a[2])[3]
                    t = 4 * math.atan(a[2])
                    area += r * r * (t - math.sin(t)) / 2
                    perimeter += abs(r * t)
                else:
                    perimeter += math.hypot(b[0] - a[0], b[1] - a[1])
        expected = truth["areaMm2"] if case == "rounded" else 48
        expected_perimeter = truth["perimeterMm"] * (
            1 if case == "rounded" else truth["targetScale"]
        )
        assert abs(area * scale**2 - expected) < 0.0002, (case, area)
        assert abs(perimeter * scale - expected_perimeter) < 0.0002, (case, perimeter)
print("PASS: 6 independent grid mm/in area/perimeter/units/closure/AUDIT readbacks")

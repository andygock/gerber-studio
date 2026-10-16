"""Unrelated DXF readback of production output, with independent analytic expectations."""

import math
import json
import hashlib
from pathlib import Path
import ezdxf
from ezdxf.math import bulge_to_arc

ROOT = Path(__file__).resolve().parents[2]
expected = {
    "rectangle": (8, 12),
    "rounded": (8 - (4 - math.pi) * 0.25**2, 10 + math.pi / 2),
    "obround": (4 + math.pi, 4 + 2 * math.pi),
    "circle": (4 * math.pi, 4 * math.pi),
}
truth = json.loads(
    (ROOT / "tests/fixtures/stencil-modifications/manifest.json").read_text()
)
rounded = json.loads(
    (ROOT / "tests/fixtures/stencil-modifications/rounding.json").read_text()
)
# Hash checks validate frozen independent references without regenerating them.
for filename, manifest in [("manifest.json", truth), ("rounding.json", rounded)]:
    for name, case in manifest["cases"].items():
        suffix = "-rounded" if filename == "rounding.json" else ""
        reference = ROOT / f"tests/fixtures/stencil-modifications/{name}{suffix}.dxf"
        assert hashlib.sha256(reference.read_bytes()).hexdigest() == case["sha256"]
for name in ["home", "crown", "v", "u"]:
    case = truth["cases"][name]
    expected[f"{name}-plain"] = (case["areaMm2"], case["perimeterMm"])
    expected[f"{name}-split"] = (case["splitAreaMm2"], case["splitPerimeterMm"])
    case = rounded["cases"][name]
    expected[f"{name}-rounded"] = (case["areaMm2"], case["perimeterMm"])
for name, (area, perimeter) in expected.items():
    for unit, scale in [("mm", 1), ("in", 25.4)]:
        doc = ezdxf.readfile(
            ROOT / f"artifacts/stencil-modifications/{name}-{unit}.dxf"
        )
        audit = doc.audit()
        assert not audit.errors and not audit.fixes
        assert doc.units == (4 if unit == "mm" else 1)
        actual_area = 0
        actual_perimeter = 0
        for entity in doc.modelspace():
            if entity.dxftype() == "CIRCLE":
                actual_area += math.pi * entity.dxf.radius**2
                actual_perimeter += 2 * math.pi * entity.dxf.radius
            else:
                assert entity.dxftype() == "LWPOLYLINE" and entity.closed
                vertices = list(entity.get_points("xyb"))
                for a, b in zip(vertices, vertices[1:] + vertices[:1]):
                    actual_area += (a[0] * b[1] - b[0] * a[1]) / 2
                    if a[2]:
                        _, _, _, radius = bulge_to_arc(a[:2], b[:2], a[2])
                        theta = 4 * math.atan(a[2])
                        actual_area += radius**2 * (theta - math.sin(theta)) / 2
                        actual_perimeter += abs(radius * theta)
                    else:
                        actual_perimeter += math.hypot(a[0] - b[0], a[1] - b[1])
        assert math.isclose(abs(actual_area) * scale**2, area, abs_tol=1e-6), (
            name,
            actual_area,
            area,
        )
        assert math.isclose(actual_perimeter * scale, perimeter, abs_tol=1e-6), (
            name,
            actual_perimeter,
            perimeter,
        )
print("PASS: 32 unrelated mm/in DXF area/perimeter/unit/closed-loop/AUDIT readbacks")

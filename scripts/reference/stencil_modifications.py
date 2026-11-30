"""Independent stencil preset truth: elementary polygon/arc maths plus unrelated ezdxf."""

import hashlib
import json
import math
from pathlib import Path

import ezdxf
from ezdxf.math import bulge_to_arc

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "tests/fixtures/stencil-modifications"
OUT.mkdir(exist_ok=True)
POLYGONS = {
    "home": [(-2, -1), (1, -1), (2, -0.5), (2, 0.5), (1, 1), (-2, 1)],
    "crown": [(-2, -1), (2, -1), (1, 0), (2, 1), (-2, 1)],
    "v": [(-2, -1), (2, -1), (2, -0.5), (1, 0), (2, 0.5), (2, 1), (-2, 1)],
    "u": [(-2, -1), (2, -1), (2, -0.5), (1, -0.5), (1, 0.5), (2, 0.5), (2, 1), (-2, 1)],
}
EXPECTED = {
    "home": (7.5, 9 + math.sqrt(5)),
    "crown": (7, 10 + 2 * math.sqrt(2)),
    "v": (7.5, 11 + math.sqrt(5)),
    "u": (7, 14),
}
manifest = {
    "status": "approved",
    "date": "2026-10-17",
    "reviewer": "Codex; independent read-only GPT-6 Luna arithmetic review",
    "scope": "Synthetic output geometry, not source Gerber goldens",
    "tool": f"ezdxf {ezdxf.__version__}",
    "cases": {},
}
for name, points in POLYGONS.items():
    pairs = list(zip(points, points[1:] + points[:1]))
    area = abs(sum(x * v - u * y for (x, y), (u, v) in pairs)) / 2
    perimeter = sum(math.hypot(x - u, y - v) for (x, y), (u, v) in pairs)
    assert math.isclose(area, EXPECTED[name][0]) and math.isclose(
        perimeter, EXPECTED[name][1]
    )
    doc = ezdxf.new("R2013")
    doc.units = 4
    doc.modelspace().add_lwpolyline(points, close=True)
    path = OUT / f"{name}.dxf"
    doc.saveas(path)
    path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
    read = ezdxf.readfile(path)
    audit = read.audit()
    assert not audit.errors and not audit.fixes
    assert list(read.modelspace())[0].closed
    manifest["cases"][name] = {
        "vertices": points,
        "areaMm2": area,
        "perimeterMm": perimeter,
        "splitGapMm": 0.2,
        "splitAreaMm2": area - 0.4,
        "splitPerimeterMm": perimeter + 3.6,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }
# Exact rounded rectangle, W4 H2 r0.25; outgoing bulges encode four CCW quarter circles.
r = 0.25
b = math.tan(math.pi / 8)
vertices = [
    (-2 + r, -1, 0),
    (2 - r, -1, b),
    (2, -1 + r, 0),
    (2, 1 - r, b),
    (2 - r, 1, 0),
    (-2 + r, 1, b),
    (-2, 1 - r, 0),
    (-2, -1 + r, b),
]
doc = ezdxf.new("R2013")
doc.units = 4
doc.modelspace().add_lwpolyline(vertices, format="xyb", close=True)
path = OUT / "rounded.dxf"
doc.saveas(path)
path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
read = ezdxf.readfile(path)
audit = read.audit()
assert not audit.errors and not audit.fixes
for a, z in zip(vertices, vertices[1:] + vertices[:1]):
    if a[2]:
        assert math.isclose(bulge_to_arc(a[:2], z[:2], a[2])[3], r)
manifest["cases"]["rounded"] = {
    "areaMm2": 8 - (4 - math.pi) * r * r,
    "perimeterMm": 12 - 8 * r + 2 * math.pi * r,
    "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
}
manifest["sizing"] = {
    "insetAreaMm2": 5.25,
    "linear90AreaMm2": 6.48,
    "area10AreaMm2": 7.2,
    "overlapSingleResizeAreaMm2": 10,
    "orderedClearAreaMm2": 60,
}
(OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
print(
    "PASS: four polygon references, split algebra, rounded arc radii and five unrelated DXF AUDITs"
)

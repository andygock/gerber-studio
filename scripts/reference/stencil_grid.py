"""Independent advanced-grid truth before implementation; no production imports."""

import hashlib
import json
import math
from pathlib import Path
import ezdxf
from ezdxf.math import bulge_to_arc

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "tests/fixtures/stencil-grid"
OUT.mkdir(exist_ok=True)
w, h, r = 46 / 15, 3.2, 0.1
b = math.tan(math.pi / 8)
doc = ezdxf.new("R2013")
doc.units = 4
for row in range(2):
    for col in range(3):
        x = -5 + col * (w + 0.4)
        y = -3.5 + row * (h + 0.6)
        doc.modelspace().add_lwpolyline(
            [
                (x + r, y, 0),
                (x + w - r, y, b),
                (x + w, y + r, 0),
                (x + w, y + h - r, b),
                (x + w - r, y + h, 0),
                (x + r, y + h, b),
                (x, y + h - r, 0),
                (x, y + r, b),
            ],
            format="xyb",
            close=True,
        )
p = OUT / "rounded-grid.dxf"
doc.saveas(p)
p.write_bytes(p.read_bytes().replace(b"\r\n", b"\n"))
read = ezdxf.readfile(p)
audit = read.audit()
assert not audit.errors and not audit.fixes
area = 0
perimeter = 0
for e in read.modelspace():
    assert e.closed
    vs = list(e.get_points("xyb"))
    for a, z in zip(vs, vs[1:] + vs[:1]):
        area += (a[0] * z[1] - z[0] * a[1]) / 2
        if a[2]:
            radius = bulge_to_arc(a[:2], z[:2], a[2])[3]
            t = 4 * math.atan(a[2])
            area += radius**2 * (t - math.sin(t)) / 2
            perimeter += abs(radius * t)
        else:
            perimeter += math.hypot(z[0] - a[0], z[1] - a[1])
expected = 6 * (w * h - (4 - math.pi) * r * r)
assert math.isclose(area, expected, abs_tol=1e-10)
assert math.isclose(
    perimeter, 6 * (2 * (w + h) - 8 * r + 2 * math.pi * r), abs_tol=1e-10
)
manifest = {
    "status": "approved",
    "date": "2026-10-17",
    "reviewer": "Codex; independent read-only GPT-6 Luna arithmetic review",
    "tool": f"ezdxf {ezdxf.__version__}",
    "sha256": hashlib.sha256(p.read_bytes()).hexdigest(),
    "areaMm2": expected,
    "perimeterMm": perimeter,
    "cellWidthMm": w,
    "cellHeightMm": h,
    "radiusMm": r,
    "boundsMm": [-5, -3.5, 5, 3.5],
    "originalAreaMm2": 96,
    "copperAreaMm2": 120,
    "originalCoveragePercent": 100 * expected / 96,
    "copperCoveragePercent": 100 * expected / 120,
    "targetAreaMm2": 48,
    "targetScale": math.sqrt(48 / expected),
}
(OUT / "manifest.json").write_text(
    json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
)
print(
    "PASS: independent six-cell rounded grid mathematics, exact arc readback and clean DXF AUDIT"
)

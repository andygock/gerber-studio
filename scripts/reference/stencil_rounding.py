"""Independent rounded-preset approval using turning-angle algebra and ezdxf offset-line intersections."""

import hashlib
import json
import math
from pathlib import Path
import ezdxf
from ezdxf.math import ConstructionLine, Vec2

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "tests/fixtures/stencil-modifications"
manifest = json.loads((OUT / "manifest.json").read_text())
result = {
    "status": "approved",
    "date": "2026-10-17",
    "reviewer": "Codex independent mathematics and unrelated ezdxf",
    "radiusMm": 0.1,
    "cases": {},
}
for name in ["home", "crown", "v", "u"]:
    points = [Vec2(p) for p in manifest["cases"][name]["vertices"]]
    r = 0.1
    area = manifest["cases"][name]["areaMm2"]
    perimeter = manifest["cases"][name]["perimeterMm"]
    vertices = []
    for i, p in enumerate(points):
        before = points[i - 1]
        after = points[(i + 1) % len(points)]
        u = (p - before).normalize()
        v = (after - p).normalize()
        turn = math.atan2(u.det(v), u.dot(v))
        sign = 1 if turn > 0 else -1
        # Intersect lines offset towards the turn centre, then project the centre onto the original edges.
        normal_u = Vec2(-u.y, u.x) * r * sign
        normal_v = Vec2(-v.y, v.x) * r * sign
        centre = ConstructionLine(before + normal_u, p + normal_u).intersect(
            ConstructionLine(p + normal_v, after + normal_v)
        )
        assert centre is not None
        entry = centre - normal_u
        exit = centre - normal_v
        assert math.isclose(
            (entry - p).magnitude, r * math.tan(abs(turn) / 2), abs_tol=1e-10
        )
        vertices.extend([(entry.x, entry.y, math.tan(turn / 4)), (exit.x, exit.y, 0)])
        area -= sign * r * r * (math.tan(abs(turn) / 2) - abs(turn) / 2)
        perimeter += r * abs(turn) - 2 * r * math.tan(abs(turn) / 2)
    doc = ezdxf.new("R2013")
    doc.units = 4
    doc.modelspace().add_lwpolyline(vertices, format="xyb", close=True)
    path = OUT / f"{name}-rounded.dxf"
    doc.saveas(path)
    path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
    read = ezdxf.readfile(path)
    audit = read.audit()
    assert not audit.errors and not audit.fixes
    result["cases"][name] = {
        "areaMm2": area,
        "perimeterMm": perimeter,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }
(OUT / "rounding.json").write_text(json.dumps(result, indent=2) + "\n")
print(
    "PASS: four rounded shape references; turning-angle maths agrees with unrelated offset-line centres; DXF AUDITs clean"
)

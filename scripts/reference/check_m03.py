"""Read independent DXF entities and check a second area calculation; no converter imports."""

import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET
import ezdxf

ROOT = Path(__file__).resolve().parents[2] / "tests/fixtures/m03"
results = []
for entry in json.loads((ROOT / "index.json").read_text()):
    expected = json.loads((ROOT / entry["expected"]).read_text())
    doc = ezdxf.readfile(ROOT / f"{entry['id'].lower()}-analytical.dxf")
    assert not doc.audit().has_errors and doc.units == 4
    areas = []
    for entity in doc.modelspace():
        if entity.dxftype() == "CIRCLE":
            areas.append(math.pi * entity.dxf.radius**2)
        else:
            assert entity.dxftype() == "LWPOLYLINE" and entity.closed
            points = list(entity.get_points("xyb"))
            area = 0
            for (x, y, b), (u, v, _) in zip(points, points[1:] + points[:1]):
                area += (x * v - u * y) / 2
                if b:
                    theta = 4 * math.atan(b)
                    radius = math.hypot(u - x, v - y) * (1 + b * b) / (4 * abs(b))
                    area += radius * radius * (theta - math.sin(theta)) / 2
            areas.append(area)
    # CIRCLE has no winding in DXF; independently specified containment supplies its sign.
    signed = [
        (-abs(a) if c[2] else abs(a))
        for a, c in zip(areas, expected["reference_contours"])
    ]
    assert abs(sum(signed) - expected["area_mm2"]) < 1e-9, entry["id"]
    assert len(areas) == expected["contours"]
    assert sum(c[2] for c in expected["reference_contours"]) == expected["holes"]
    svg = ET.parse(ROOT / f"{entry['id'].lower()}-analytical.svg").getroot()
    x0, y0, x1, y1 = expected["bounds_mm"]
    assert abs(float(svg.attrib["width"][:-2]) - (x1 - x0)) < 1e-12
    assert abs(float(svg.attrib["height"][:-2]) - (y1 - y0)) < 1e-12
    results.append(
        {
            "id": entry["id"],
            "area_mm2_from_dxf": sum(signed),
            "contours": len(areas),
            "audit_errors": 0,
        }
    )
print(json.dumps(results, indent=2))

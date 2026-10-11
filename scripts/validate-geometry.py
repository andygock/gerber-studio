"""Unrelated DXF/XML readers verify production geometry against frozen independent facts."""

import json
import math
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import ezdxf

ROOT = Path(__file__).resolve().parents[1]
directory = Path(sys.argv[1])
for i in range(7, 20):
    stem = f"f{i:03}"
    expected = json.loads((ROOT / f"tests/fixtures/m03/{stem}.json").read_text())
    doc = ezdxf.readfile(directory / f"{stem}.dxf")
    audit = doc.audit()
    assert (
        not audit.errors
        and not audit.fixes
        and doc.units == 4
        and doc.dxfversion == "AC1027"
    )
    entities = list(doc.modelspace())
    assert len(entities) == expected["contours"]
    areas = []
    for entity in entities:
        if entity.dxftype() == "CIRCLE":
            # Find its independently specified circle rather than trusting entity order.
            matches = [
                c
                for c in expected["reference_contours"]
                if c[0] == "circle"
                and abs(c[1][0] - entity.dxf.center.x) < 1e-9
                and abs(c[1][1] - entity.dxf.center.y) < 1e-9
                and abs(c[1][2] - entity.dxf.radius) < 1e-9
            ]
            assert len(matches) == 1
            areas.append(math.pi * entity.dxf.radius**2 * (-1 if matches[0][2] else 1))
        else:
            assert entity.dxftype() == "LWPOLYLINE" and entity.closed
            points = list(entity.get_points("xyb"))
            area = 0
            for (x, y, b), (u, v, _) in zip(points, points[1:] + points[:1]):
                area += (x * v - u * y) / 2
                if b:
                    theta = 4 * math.atan(b)
                    radius = math.hypot(u - x, v - y) * (1 + b * b) / (4 * abs(b))
                    area += radius**2 * (theta - math.sin(theta)) / 2
            areas.append(area)
    assert abs(sum(areas) - expected["area_mm2"]) < 1e-8, (stem, areas)
    svg = ET.parse(directory / f"{stem}.svg").getroot()
    x0, y0, x1, y1 = expected["bounds_mm"]
    assert svg.tag == "{http://www.w3.org/2000/svg}svg"
    assert abs(float(svg.attrib["width"][:-2]) - (x1 - x0)) < 1e-9
    assert abs(float(svg.attrib["height"][:-2]) - (y1 - y0)) < 1e-9
    assert all(
        abs(a - b) < 1e-9
        for a, b in zip(
            map(float, svg.attrib["viewBox"].split()), (x0, -y1, x1 - x0, y1 - y0)
        )
    )
    assert svg[0].attrib["fill-rule"] == "evenodd"
    print(
        f"PASS {stem}: SVG XML/raster, exact DXF signed area/winding/closure, topology and clean AUDIT"
    )

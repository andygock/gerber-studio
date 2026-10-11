"""Read production exports with unrelated XML/ezdxf readers and approved mathematics."""

import json
import math
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import ezdxf
from ezdxf import bbox

mode, directory = sys.argv[1], Path(sys.argv[2])
root = Path(__file__).resolve().parents[1]
for fixture in ("f001", "f002", "f003", "f005", "f006"):
    expected = json.loads(
        (root / f"tests/fixtures/expected/{fixture}.json").read_text()
    )
    x0, y0, x1, y1 = expected["bounds_mm"]
    if mode == "svg":
        svg = ET.parse(directory / f"{fixture}.svg").getroot()
        assert svg.tag == "{http://www.w3.org/2000/svg}svg"
        assert abs(float(svg.attrib["width"][:-2]) - (x1 - x0)) < 1e-9
        assert abs(float(svg.attrib["height"][:-2]) - (y1 - y0)) < 1e-9
        assert all(
            abs(a - b) < 1e-9
            for a, b in zip(
                map(float, svg.attrib["viewBox"].split()), (x0, -y1, x1 - x0, y1 - y0)
            )
        )
        assert svg[0].attrib["transform"] == "scale(1,-1)"
    else:
        doc = ezdxf.readfile(directory / f"{fixture}.dxf")
        audit = doc.audit()
        assert not audit.errors and not audit.fixes, (
            fixture,
            audit.errors,
            audit.fixes,
        )
        assert doc.dxfversion == "AC1027" and doc.units == 4
        entities = list(doc.modelspace())
        assert len(entities) == 1
        box = bbox.extents(entities)
        assert all(
            abs(a - b) < 1e-9
            for a, b in zip(
                (box.extmin.x, box.extmin.y, box.extmax.x, box.extmax.y),
                (x0, y0, x1, y1),
            )
        )
        entity = entities[0]
        if fixture in ("f001", "f006"):
            assert entity.dxftype() == "CIRCLE"
            area = math.pi * entity.dxf.radius**2
        else:
            assert entity.dxftype() == "LWPOLYLINE" and entity.closed
            points = list(entity.get_points("xyb"))
            if fixture == "f003":
                assert points == [(1, 0.5, 0), (3, 0.5, 1), (3, 1.5, 0), (1, 1.5, 1)]
                area = 2 + math.pi / 4
            else:
                area = (
                    sum(
                        p[0] * q[1] - q[0] * p[1]
                        for p, q in zip(points, points[1:] + points[:1])
                    )
                    / 2
                )
        assert abs(area - expected["area_mm2"]) < 1e-9
    print(
        f"PASS {fixture}: independent {mode} read-back and approved physical expectations"
    )

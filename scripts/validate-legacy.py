"""Read production SVG/DXF with unrelated XML/CAD libraries against frozen mathematical facts."""

import json, math, sys, xml.etree.ElementTree as ET
from pathlib import Path
import ezdxf
from ezdxf import bbox

directory = Path(sys.argv[1])


def signed_area(points):
    result = 0
    for (x, y, b), (u, v, _) in zip(points, points[1:] + points[:1]):
        result += (x * v - u * y) / 2
        if b:
            angle = 4 * math.atan(b)
            radius = math.hypot(u - x, v - y) * (1 + b * b) / (4 * abs(b))
            result += radius * radius * (angle - math.sin(angle)) / 2
    return result


for n in range(1, 27):
    stem = f"l{n:03}"
    facts = json.loads(
        Path(f"tests/fixtures/legacy/{stem}.json").read_text(encoding="utf8")
    )
    assert facts["review_status"] == "approved"
    tolerance = facts["tolerance_mm"] + 1e-8
    x0, y0, x1, y1 = facts["bounds_mm"]
    xml = ET.parse(directory / f"{stem}.svg").getroot()
    vb = list(map(float, xml.attrib["viewBox"].split()))
    assert (
        max(
            abs(vb[0] - x0),
            abs(-vb[1] - y1),
            abs(vb[0] + vb[2] - x1),
            abs(-vb[1] - vb[3] - y0),
        )
        < tolerance
    )
    assert xml[0].attrib["fill-rule"] == "evenodd"
    for mode in ["outlines", "filled"]:
        for units in ["mm", "in"]:
            scale = 25.4 if units == "in" else 1
            doc = ezdxf.readfile(directory / f"{stem}-{mode}-{units}.dxf")
            a = doc.audit()
            assert (
                not a.errors
                and not a.fixes
                and doc.dxfversion == "AC1027"
                and doc.units == (1 if units == "in" else 4)
            )
            box = bbox.extents(doc.modelspace())
            bounds = [
                box.extmin.x * scale,
                box.extmin.y * scale,
                box.extmax.x * scale,
                box.extmax.y * scale,
            ]
            assert all(
                abs(a - b) < tolerance for a, b in zip(bounds, facts["bounds_mm"])
            ), (stem, bounds)
            if mode == "filled":
                h = list(doc.modelspace())[0]
                assert h.dxftype() == "HATCH" and h.dxf.hatch_style == 0
                assert len(h.paths) == (facts["components"] + facts["holes"])
                # DXF Outermost (16) marks depth1 only; deeper holes have Default flags.
                loop_areas = [
                    signed_area([(x * scale, y * scale, b) for x, y, b in p.vertices])
                    for p in h.paths
                ]
                assert sum(a < 0 for a in loop_areas) == facts["holes"]
                assert sum(a > 0 for a in loop_areas) == facts["components"]
                area = sum(
                    signed_area([(x * scale, y * scale, b) for x, y, b in p.vertices])
                    for p in h.paths
                )
                assert abs(area - facts["area_mm2"]) < facts["area_tolerance_mm2"], (
                    stem,
                    area,
                    facts["area_mm2"],
                )
            else:
                assert len(list(doc.modelspace())) == (
                    facts["components"] + facts["holes"]
                )
                assert all(
                    e.dxftype() == "CIRCLE"
                    or (e.dxftype() == "LWPOLYLINE" and e.closed)
                    for e in doc.modelspace()
                )
    print(
        "PASS",
        stem,
        "independent SVG XML/raster and four DXF physical-boundary/HATCH/audit read-backs",
    )

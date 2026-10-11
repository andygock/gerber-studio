"""Independent DXF entity reconstruction against frozen mathematical expectations."""

import sys, json, math
from pathlib import Path
import ezdxf
from ezdxf import bbox

out = Path(sys.argv[1])


def signed_area(points):
    value = 0
    for (x, y, b), (u, v, _) in zip(points, points[1:] + points[:1]):
        value += (x * v - u * y) / 2
        if b:
            angle = 4 * math.atan(b)
            radius = math.hypot(u - x, v - y) * (1 + b * b) / (4 * abs(b))
            value += radius * radius * (angle - math.sin(angle)) / 2
    return value


for n in [42, 43, 44]:
    stem = f"f0{n}"
    facts = json.loads(
        Path(f"tests/fixtures/m08/{stem}.json").read_text(encoding="utf8")
    )
    assert facts["review_status"] == "approved" and facts["reviewer"] == "Codex"
    for mode in ["outlines", "filled"]:
        for units in ["mm", "in"]:
            doc = ezdxf.readfile(out / f"{stem}-{mode}-{units}.dxf")
            assert not doc.audit().has_errors
            factor = 25.4 if units == "in" else 1
            assert doc.header["$INSUNITS"] == (1 if units == "in" else 4)
            area = 0
            holes = 0
            components = 0
            for entity in doc.modelspace():
                if entity.dxftype() == "CIRCLE":
                    # Fixture clear circles have radius .25; the independent reference fixes their role.
                    hole = (
                        facts["holes"] > 0
                        and abs(entity.dxf.radius * factor - 0.25) < 1e-8
                    )
                    area += (
                        (-1 if hole else 1)
                        * math.pi
                        * (entity.dxf.radius * factor) ** 2
                    )
                    holes += hole
                    components += not hole
                elif entity.dxftype() == "LWPOLYLINE":
                    assert entity.closed
                    p = list(entity.get_points())
                    assert all(v[4] == 0 for v in p)
                    area += (
                        abs(
                            sum(
                                p[i][0] * p[(i + 1) % len(p)][1]
                                - p[i][1] * p[(i + 1) % len(p)][0]
                                for i in range(len(p))
                            )
                        )
                        / 2
                        * factor**2
                    )
                    components += 1
                elif entity.dxftype() == "HATCH":
                    for loop in entity.paths:
                        hole = not bool(loop.path_type_flags & 1)
                        holes += hole
                        components += not hole
                        if hasattr(loop, "vertices"):
                            p = list(loop.vertices)
                            value = abs(signed_area(p))
                        else:
                            edges = loop.edges
                            assert len(edges) == 1
                            e = edges[0]
                            assert abs(e.end_angle - e.start_angle) == 360
                            value = math.pi * e.radius**2
                        area += (-1 if hole else 1) * value * factor**2
                else:
                    raise AssertionError("Unexpected entity")
            assert abs(area - facts["area_mm2"]) < 1e-7, (stem, mode, area)
            assert (components, holes) == (facts["components"], facts["holes"]), (
                stem,
                mode,
                components,
                holes,
            )
            if mode == "outlines":
                ext = bbox.extents(doc.modelspace(), fast=False)
                values = [ext.extmin.x, ext.extmin.y, ext.extmax.x, ext.extmax.y]
                assert all(
                    abs(v * factor - e) < 1e-8
                    for v, e in zip(values, facts["bounds_mm"])
                )
            print("PASS", stem, mode, units, "independent area/topology/units/audit")

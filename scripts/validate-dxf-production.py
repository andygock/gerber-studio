"""Independent ezdxf reader reconstructs physical signed areas, HATCH paths and CAD layers."""

import json, math, sys
from pathlib import Path
import ezdxf
from ezdxf import bbox

directory = Path(sys.argv[1])


def area(points):
    total = 0
    for (x, y, b), (u, v, _) in zip(points, points[1:] + points[:1]):
        total += (x * v - u * y) / 2
        if b:
            angle = 4 * math.atan(b)
            radius = math.hypot(u - x, v - y) * (1 + b * b) / (4 * abs(b))
            total += radius * radius * (angle - math.sin(angle)) / 2
    return abs(total)


def read(path, units):
    doc = ezdxf.readfile(path)
    a = doc.audit()
    assert not a.errors and not a.fixes, (path, a.errors, a.fixes)
    assert doc.dxfversion == "AC1027" and doc.units == (1 if units == "in" else 4)
    handles = [entity.dxf.handle for entity in doc.entitydb.values() if entity.is_alive]
    assert len(handles) == len(set(handles))
    assert all(
        e.dxf.owner == doc.modelspace().block_record_handle for e in doc.modelspace()
    )
    return doc


review = json.loads(Path("tests/fixtures/m05/review.json").read_text())
for case in review["cases"]:
    doc = read(directory / case["file"], case["units"])
    scale = 25.4 if case["units"] == "in" else 1
    ref = json.loads(Path(f"tests/fixtures/m03/{case['fixture']}.json").read_text())
    box = bbox.extents(doc.modelspace(), fast=False)
    actual = [
        box.extmin.x * scale,
        box.extmin.y * scale,
        box.extmax.x * scale,
        box.extmax.y * scale,
    ]
    assert all(abs(a - b) < 0.00001 for a, b in zip(actual, case["bounds_mm"])), (
        case["file"],
        actual,
    )
    values = []
    depths = []
    if case["mode"] == "filled":
        entities = list(doc.modelspace())
        assert len(entities) == 1 and entities[0].dxftype() == "HATCH"
        h = entities[0]
        assert (
            h.dxf.solid_fill == 1 and h.dxf.hatch_style == 0 and h.dxf.associative == 0
        )
        for p in h.paths:
            assert p.is_closed and len(p.vertices) >= 2
            values.append(area([(x * scale, y * scale, b) for x, y, b in p.vertices]))
            depths.append(
                0 if p.path_type_flags & 1 else 1 if p.path_type_flags & 16 else 2
            )
        assert depths.count(1) == case["holes"]
    else:
        for e in doc.modelspace():
            if e.dxftype() == "CIRCLE":
                values.append(math.pi * (e.dxf.radius * scale) ** 2)
            else:
                assert e.dxftype() == "LWPOLYLINE" and e.closed
                values.append(
                    area([(x * scale, y * scale, b) for x, y, b in e.get_points("xyb")])
                )
    expected = [
        math.pi * c[1][2] ** 2 if c[0] == "circle" else area(c[1])
        for c in ref["reference_contours"]
    ]
    assert len(values) == case["contours"] and all(
        abs(a - b) < 1e-8 for a, b in zip(sorted(values), sorted(expected))
    )
    assert (
        abs(
            sum(
                (-1 if hole else 1) * value
                for value, (_, _, hole) in zip(expected, ref["reference_contours"])
            )
            - case["area_mm2"]
        )
        < 1e-8
    )
    if case["mode"] == "filled":
        assert (
            abs(
                sum((-1 if d % 2 else 1) * v for v, d in zip(values, depths))
                - case["area_mm2"]
            )
            < 1e-8
        )
    print(
        "PASS",
        case["file"],
        "clean audit, ownership, closed exact boundaries, physical area and hole/island classification",
    )
for units in ["mm", "in"]:
    scale = 25.4 if units == "in" else 1
    for mode in ["outlines", "filled"]:
        doc = read(directory / f"a001-{mode}-{units}.dxf", units)
        entities = list(doc.modelspace())
        assert len(entities) == 2
        assert [e.dxf.layer for e in entities] == ["sameboard", "sameboard_2"]
        assert all(
            doc.layers.get(e.dxf.layer).dxf.true_color == 0x8EE1BF for e in entities
        )
        if mode == "outlines":
            rect, circle = entities
            assert (
                abs(circle.dxf.center.x * scale - 25.4) < 1e-10
                and abs(circle.dxf.center.y * scale - 12.7) < 1e-10
            )
            assert abs(circle.dxf.radius * scale - 2.54) < 1e-10
            xs = [v[0] * scale for v in rect.get_points("xy")]
            ys = [v[1] * scale for v in rect.get_points("xy")]
            assert abs(min(xs) - 22.4) < 1e-10 and abs(max(xs) - 28.4) < 1e-10
            assert abs(min(ys) - 10.7) < 1e-10 and abs(max(ys) - 14.7) < 1e-10
        print(
            "PASS A001",
            mode,
            units,
            "distinct duplicate-safe layers and shared absolute coordinates",
        )

"""Independent ezdxf reader reconstructs physical signed areas, HATCH paths and CAD layers."""

import hashlib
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

fixture_hashes = {
    "mm": "d239cb6aaa7304a10a4dcaa6ee003104c63d92da65b682724b1c7c540baf40b4",
    "in": "21beb286bb9f252d11634c155b65ace461184530c525f852b2eff99386289e3b",
}


def check_hatches(path, units, scale, reexported):
    doc = read(path, units)
    box = bbox.extents(doc.modelspace())
    bounds = [box.extmin.x, box.extmin.y, box.extmax.x, box.extmax.y]
    assert all(abs(a * scale - b) < 1e-9 for a, b in zip(bounds, [20, -10, 40, 6]))
    stencil, marks = list(doc.modelspace())
    assert [stencil.dxf.layer, marks.dxf.layer] == ["Stencil", "Marks"]
    assert sorted(p.path_type_flags for p in stencil.paths) == [2, 3, 18]
    assert [p.path_type_flags for p in marks.paths] == [3]
    expected = {
        3: (320, 0),
        18: (25 * math.pi, -1 if reexported else 1),
        2: (4 * math.pi, 1),
    }
    for h in (stencil, marks):
        assert (
            h.dxftype() == "HATCH" and h.dxf.solid_fill == 1 and h.dxf.hatch_style == 0
        )
        for p in h.paths:
            value, bulge = (
                expected[p.path_type_flags] if h is stencil else (math.pi / 4, 1)
            )
            points = [(x * scale, y * scale, b) for x, y, b in p.vertices]
            assert p.is_closed and all(b == bulge for _, _, b in points)
            assert abs(area(points) - value) < 1e-9, (path, points)


for units, sha256 in fixture_hashes.items():
    scale = 25.4 if units == "in" else 1
    fixture = Path(f"tests/fixtures/dxf-hatch/nested-{units}.dxf")
    assert hashlib.sha256(fixture.read_bytes()).hexdigest() == sha256
    check_hatches(fixture, units, scale, reexported=False)
    check_hatches(
        directory / f"nested-hatch-{units}.dxf", units, scale, reexported=True
    )
    print(
        "PASS nested hatch",
        units,
        "independent fixture and imported material re-export",
    )

    linework = read(directory / f"open-linework-{units}.dxf", units)
    arc, line = list(linework.modelspace())
    assert [arc.dxftype(), line.dxftype()] == ["ARC", "LINE"]
    assert [arc.dxf.layer, line.dxf.layer] == ["Cut", "Guide"]
    assert [arc.dxf.start_angle, arc.dxf.end_angle] == [270, 0]
    points = [
        arc.dxf.center.x,
        arc.dxf.center.y,
        arc.dxf.radius,
        line.dxf.start.x,
        line.dxf.start.y,
        line.dxf.end.x,
        line.dxf.end.y,
    ]
    assert all(
        abs(a * scale - b) < 1e-9 for a, b in zip(points, [22, -2, 2, 20, -2, 23, -2])
    )
    print("PASS linework", units, "offset coordinates, signed sweep and layers")

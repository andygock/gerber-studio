"""Independent ezdxf reader reconstructs physical signed areas, HATCH paths and CAD layers."""

import hashlib
import json, math, sys
from pathlib import Path
import ezdxf
from ezdxf import bbox
from ezdxf.render import TraceBuilder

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

supplier_file = Path("tests/fixtures/dxf-supplier/annotated-mm.dxf")
assert hashlib.sha256(supplier_file.read_bytes()).hexdigest() == (
    "391a446409b449cdc105a234101d7909d614d3866ecfc8ef1fa30774b443036c"
)
supplier = read(supplier_file, "mm").modelspace()
polyline = supplier.query("POLYLINE").first
assert polyline.dxf.handle == "35" and polyline.vertices[0].dxf.bulge == 1
assert bbox.extents([polyline]).extmin.isclose((10, -8, 0))
source_arcs = [
    list(instance.virtual_entities())[1]
    for instance in supplier.query("INSERT").first.multi_insert()
]
curves = read(directory / "supplier-curves-mm.dxf", "mm").modelspace()
exported = list(curves.query("ELLIPSE"))
assert len(exported) == 3
for actual, expected in zip(exported, [*source_arcs, supplier.query("ELLIPSE").first]):
    assert actual.dxftype() == "ELLIPSE" and actual.dxf.layer == "Cut"
    assert actual.dxf.center.isclose(expected.dxf.center, abs_tol=1e-9)
    start, end = expected.start_point, expected.end_point
    # Gerber Studio writes the equivalent counterclockwise sweep about world +Z.
    if expected.dxf.extrusion.z < 0:
        start, end = end, start
    assert actual.start_point.isclose(start, abs_tol=1e-9)
    assert actual.end_point.isclose(end, abs_tol=1e-9)
    assert math.isclose(
        actual.dxf.major_axis.magnitude, expected.dxf.major_axis.magnitude, abs_tol=1e-9
    )
    assert math.isclose(actual.dxf.ratio, expected.dxf.ratio, abs_tol=1e-12)
exported_spline = curves.query("SPLINE").first
assert exported_spline.dxf.layer == "Cut"
sp = exported_spline.construction_tool()
assert sp.point(0).isclose((62, 0, 0), abs_tol=1e-9)
assert sp.point(1).isclose((60, 2, 0), abs_tol=1e-9)
assert sp.point(0.5).isclose((60 + math.sqrt(2), math.sqrt(2), 0), abs_tol=1e-9)
print("PASS supplier DXF fixture and native ellipse and spline exports")

width_doc = read(directory / "supplier-width-mm.dxf", "mm")
width = width_doc.modelspace().query("LWPOLYLINE").first
assert width.dxf.layer == "Stencil"
corners = {(20, -7), (20, -5), (24, -8), (24, -4)}
(face,) = TraceBuilder.from_polyline(width).faces()
assert {tuple(point) for point in face} == corners
width_material = read(directory / "supplier-width-filled-mm.dxf", "mm")
(hatch,) = width_material.modelspace()
(boundary,) = hatch.paths
assert {(x, y) for x, y, _ in boundary.vertices} == corners
assert abs(area(boundary.vertices) - 12) < 1e-9
print("PASS supplier polyline widths in native linework and filled material")

centimetres_path = Path("tests/fixtures/dxf-supplier/units-cm.dxf")
assert hashlib.sha256(centimetres_path.read_bytes()).hexdigest() == (
    "2c00e32a8338196e58802e46a5af60fd730f36011bfc767a501609bd59619b8b"
)
centimetres = ezdxf.readfile(centimetres_path)
audit = centimetres.audit()
assert centimetres.units == 5 and not audit.errors and not audit.fixes
(source_circle,) = centimetres.modelspace()
(converted_circle,) = read(directory / "supplier-converted-mm.dxf", "mm").modelspace()
assert converted_circle.dxf.center.isclose(source_circle.dxf.center * 10, abs_tol=1e-9)
assert math.isclose(
    converted_circle.dxf.radius, source_circle.dxf.radius * 10, abs_tol=1e-9
)
print("PASS centimetre conversion at the source origin")

affine_path = Path("tests/fixtures/dxf-supplier/affine-polyline-mm.dxf")
assert hashlib.sha256(affine_path.read_bytes()).hexdigest() == (
    "346cd9e4f7e6dc87ec8bc4c524833c607401b5ed683daebc95497912bcc57212"
)
read(affine_path, "mm")
affine = read(directory / "supplier-affine-polylines-mm.dxf", "mm").modelspace()
ellipse, chord, strip = list(affine)
assert [e.dxftype() for e in affine] == ["ELLIPSE", "LINE", "LWPOLYLINE"]
assert [e.dxf.layer for e in affine] == ["Bounds", "Bounds", "Trace"]
assert ellipse.start_point.isclose((100, 20, 0), abs_tol=1e-9)
assert ellipse.end_point.isclose((108, 20, 0), abs_tol=1e-9)
assert chord.dxf.start.isclose((108, 20, 0), abs_tol=1e-9)
assert chord.dxf.end.isclose((100, 20, 0), abs_tol=1e-9)
assert bbox.extents([ellipse]).extmin.isclose((100, 14, 0), abs_tol=1e-9)
assert strip.closed and {(x, y) for x, y in strip.get_points("xy")} == (
    {(10, -8), (10, -2), (18, -11), (18, 1)}
)
print("PASS non-uniform bulge and physical polyline width read-back")

"""Read production DXF through unrelated ezdxf and compare frozen rational truth."""

import json
import xml.etree.ElementTree as ET
from pathlib import Path

import ezdxf

ROOT = Path(__file__).resolve().parents[2]


def canonical(points):
    vertices = [(round(x, 7), round(y, 7)) for x, y in points]
    # Clipping may insert the contact on an otherwise straight edge. Compare
    # geometric boundaries, not a particular segmentation of that edge.
    simplified = []
    for i, b in enumerate(vertices):
        a, c = vertices[i - 1], vertices[(i + 1) % len(vertices)]
        cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        between = (b[0] - a[0]) * (b[0] - c[0]) + (b[1] - a[1]) * (b[1] - c[1])
        if abs(cross) > 1e-10 or between > 0:
            simplified.append(b)
    vertices = simplified
    assert len(vertices) >= 3
    return min(tuple(vertices[i:] + vertices[:i]) for i in range(len(vertices)))


def shape(points):
    return min(canonical(points), canonical(list(reversed(points))))


for n in range(53, 69):
    stem = f"f0{n}"
    folder = (
        "hole-contacts"
        if n >= 63
        else "touching-holes"
        if n >= 58
        else "point-contacts"
    )
    expected = json.loads((ROOT / f"tests/fixtures/{folder}/{stem}.json").read_text())
    boundaries = sorted(shape(p) for p, _ in expected["boundaries"])
    for units in ["mm", "in"]:
        scale = 25.4 if units == "in" else 1
        svg = ET.parse(ROOT / f"artifacts/point-contacts/{stem}-{units}.svg").getroot()
        x0, y0, x1, y1 = expected["bounds_mm"]
        assert abs(float(svg.attrib["width"][: -len(units)]) * scale - (x1 - x0)) < 1e-9
        assert (
            abs(float(svg.attrib["height"][: -len(units)]) * scale - (y1 - y0)) < 1e-9
        )
        assert [float(v) for v in svg.attrib["viewBox"].split()] == [
            x0,
            -y1,
            x1 - x0,
            y1 - y0,
        ]
        for mode in ["outlines", "filled"]:
            path = ROOT / f"artifacts/point-contacts/{stem}-{units}-{mode}.dxf"
            doc = ezdxf.readfile(path)
            audit = doc.audit()
            assert not audit.errors and not audit.fixes, (
                path,
                audit.errors,
                audit.fixes,
            )
            assert doc.units == (1 if units == "in" else 4)
            entities = list(doc.modelspace())
            if mode == "outlines":
                assert len(entities) == expected["contours"]
                assert all(e.dxftype() == "LWPOLYLINE" and e.closed for e in entities)
                points = [
                    [(x * scale, y * scale) for x, y in e.get_points("xy")]
                    for e in entities
                ]
            else:
                assert len(entities) == 1 and entities[0].dxftype() == "HATCH"
                hatch = entities[0]
                assert hatch.dxf.hatch_style == 0 and hatch.dxf.solid_fill == 1
                assert len(hatch.paths) == expected["contours"]
                assert all(
                    p.is_closed and all(bulge == 0 for _, _, bulge in p.vertices)
                    for p in hatch.paths
                )
                points = [
                    [(x * scale, y * scale) for x, y, _ in p.vertices]
                    for p in hatch.paths
                ]
            assert sorted(shape(p) for p in points) == boundaries, path
            signed_area = sum(
                sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1])) / 2
                for p in points
            )
            assert abs(signed_area - expected["area_mm2"]) < 1e-7, (path, signed_area)
print(
    "PASS: 64 contact DXF mm/in outline/HATCH readbacks, closed exact boundaries, signed areas, units and zero-error/fix AUDITs"
)

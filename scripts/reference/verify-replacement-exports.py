"""Unrelated DXF readback and SVG truth from S001 algebra; no production imports."""

from pathlib import Path
import xml.etree.ElementTree as ET

import ezdxf

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "artifacts/replacement"


def rectangle(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


windows = [
    rectangle(*b) for b in [(0, 0, 12, 8), (1, 1, 4, 7), (5, 1, 8, 7), (9, 1, 11, 7)]
]
cases = {
    "windows": (windows, [0, 0, 12, 8], 48),
    "aligned": (
        [[(120 - y, 40 + x) for x, y in loop] for loop in windows],
        [112, 40, 120, 52],
        48,
    ),
    "modified": (
        [
            rectangle(-1, -0.5, 1, 0.5),
            rectangle(9.5, -1, 10.5, 1),
            rectangle(19, -1, 21, 1),
        ],
        [-1, -1, 21, 1],
        8,
    ),
}


def canonical(points):
    # Boundary identity ignores start vertex/winding; the separate signed-area check still enforces hole polarity.
    loop = [(round(x, 7), round(y, 7)) for x, y in points]
    candidates = []
    for direction in [loop, list(reversed(loop))]:
        candidates.extend(
            tuple(direction[i:] + direction[:i]) for i in range(len(loop))
        )
    return min(candidates)


for name, (loops, bounds, expected_area) in cases.items():
    x0, y0, x1, y1 = bounds
    path = " ".join(
        "M " + " L ".join(f"{x},{-y}" for x, y in loop) + " Z" for loop in loops
    )
    reference = f'<svg xmlns="http://www.w3.org/2000/svg" width="{x1 - x0}mm" height="{y1 - y0}mm" viewBox="{x0} {-y1} {x1 - x0} {y1 - y0}"><path d="{path}" fill="black" fill-rule="evenodd"/></svg>'
    (OUT / f"{name}-reference.svg").write_text(reference, encoding="utf-8")
    expected = sorted(canonical(loop) for loop in loops)
    for units in ["mm", "in"]:
        scale = 25.4 if units == "in" else 1
        svg = ET.parse(OUT / f"{name}-{units}.svg").getroot()
        assert abs(float(svg.attrib["width"][: -len(units)]) * scale - (x1 - x0)) < 1e-8
        assert (
            abs(float(svg.attrib["height"][: -len(units)]) * scale - (y1 - y0)) < 1e-8
        )
        assert all(
            abs(a - b) < 1e-8
            for a, b in zip(
                map(float, svg.attrib["viewBox"].split()), [x0, -y1, x1 - x0, y1 - y0]
            )
        )
        for mode in ["outlines", "filled"]:
            doc = ezdxf.readfile(OUT / f"{name}-{units}-{mode}.dxf")
            audit = doc.audit()
            assert not audit.errors and not audit.fixes
            assert doc.units == (1 if units == "in" else 4)
            entities = list(doc.modelspace())
            if mode == "outlines":
                assert all(e.dxftype() == "LWPOLYLINE" and e.closed for e in entities)
                points = [
                    [(x * scale, y * scale) for x, y in e.get_points("xy")]
                    for e in entities
                ]
            else:
                assert len(entities) == 1 and entities[0].dxftype() == "HATCH"
                hatch = entities[0]
                assert hatch.dxf.hatch_style == 0 and hatch.dxf.solid_fill == 1
                assert all(
                    p.is_closed and all(b == 0 for _, _, b in p.vertices)
                    for p in hatch.paths
                )
                points = [
                    [(x * scale, y * scale) for x, y, _ in p.vertices]
                    for p in hatch.paths
                ]
            assert sorted(canonical(loop) for loop in points) == expected, (
                name,
                units,
                mode,
            )
            signed = sum(
                sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1])) / 2
                for p in points
            )
            assert abs(signed - expected_area) < 1e-7, (name, units, mode, signed)
print(
    "PASS: 12 replacement DXF outline/HATCH mm/in readbacks; exact S001 boundaries/areas/topology, units and zero-error/fix AUDITs"
)

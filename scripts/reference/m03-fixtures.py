"""M03 independent mathematics/source/SVG/DXF builders; no production imports or approval."""

from pathlib import Path
import hashlib
import json
import math
import ezdxf
from ezdxf.sections.classes import REQUIRED_CLASSES, REQ_R2004

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / "tests/fixtures/m03"
manifest = json.loads((ROOT / "tests/fixtures/manifest.json").read_text())
assert not any(
    f["id"] == "F007" and f["status"] == "approved" for f in manifest["fixtures"]
), "Approved M03 references are frozen"
DEST.mkdir(exist_ok=True)
ezdxf.options.write_fixed_meta_data_for_testing = True


def coord(x, y, d=3):
    return f"X{round(x * 1e6)}Y{round(y * 1e6)}D{d:02}*"


def rect_region(x, y, width, height):
    return [
        "G36*",
        coord(x, y, 2),
        coord(x + width, y, 1),
        coord(x + width, y + height, 1),
        coord(x, y + height, 1),
        coord(x, y, 1),
        "G37*",
    ]


def rect(x, y, w, h):
    return [(x, y, 0), (x + w, y, 0), (x + w, y + h, 0), (x, y + h, 0)]


def stroke(start, end, r):
    dx, dy = end[0] - start[0], end[1] - start[1]
    length = math.hypot(dx, dy)
    nx, ny = -dy / length * r, dx / length * r
    return [
        (start[0] - nx, start[1] - ny, 0),
        (end[0] - nx, end[1] - ny, 1),
        (end[0] + nx, end[1] + ny, 0),
        (start[0] + nx, start[1] + ny, 1),
    ]


def curved_stroke(radius, angle, sweep, width):
    # References follow a CCW centreline, reversing a CW source when necessary.
    if sweep < 0:
        angle += sweep
        sweep = -sweep
    outer, inner = radius + width / 2, radius - width / 2
    end = angle + sweep
    return [
        (outer * math.cos(angle), outer * math.sin(angle), math.tan(sweep / 4)),
        (outer * math.cos(end), outer * math.sin(end), 1),
        (inner * math.cos(end), inner * math.sin(end), -math.tan(sweep / 4)),
        (inner * math.cos(angle), inner * math.sin(angle), 1),
    ]


fixtures = [
    (
        "F007",
        "diagonal-capsule",
        ["%ADD10C,1*%", "D10*", "G01*", coord(1, 1, 2), coord(4, 5, 1)],
        [("path", stroke((1, 1), (4, 5), 0.5), False)],
        [0.5, 0.5, 4.5, 5.5],
        5 + math.pi / 4,
        0,
        1,
        "5*1 + pi/4",
    ),
    (
        "F008",
        "quarter-ccw",
        [
            "%ADD10C,1*%",
            "D10*",
            "G75*",
            "G03*",
            coord(4, 0, 2),
            "X0Y4000000I-4000000J0D01*",
        ],
        [("path", curved_stroke(4, 0, math.pi / 2, 1), False)],
        [-0.5, -0.5, 4.5, 4.5],
        9 * math.pi / 4,
        0,
        1,
        "4*(pi/2)*1 + pi/4",
    ),
    (
        "F009",
        "half-cw",
        [
            "%ADD10C,1*%",
            "D10*",
            "G75*",
            "G02*",
            coord(4, 0, 2),
            "X-4000000Y0I-4000000J0D01*",
        ],
        [("path", curved_stroke(4, 0, -math.pi, 1), False)],
        [-4.5, -4.5, 4.5, 0.5],
        17 * math.pi / 4,
        0,
        1,
        "4*pi*1 + pi/4",
    ),
    (
        "F010",
        "full-circle-stroke",
        [
            "%ADD10C,1*%",
            "D10*",
            "G75*",
            "G03*",
            coord(4, 0, 2),
            "X4000000Y0I-4000000J0D01*",
        ],
        [("circle", (0, 0, 4.5), False), ("circle", (0, 0, 3.5), True)],
        [-4.5, -4.5, 4.5, 4.5],
        8 * math.pi,
        1,
        1,
        "pi*(4.5^2-3.5^2)",
    ),
    (
        "F011",
        "annulus-polarity",
        [
            "%ADD10C,6*%",
            "%ADD11C,2*%",
            "D10*",
            coord(5, 5),
            "%LPC*%",
            "D11*",
            coord(5, 5),
        ],
        [("circle", (5, 5, 3), False), ("circle", (5, 5, 1), True)],
        [2, 2, 8, 8],
        8 * math.pi,
        1,
        1,
        "pi*(3^2-1^2)",
    ),
    (
        "F012",
        "overlap-rectangles",
        ["%ADD10R,4X4*%", "D10*", coord(3, 3), coord(5, 3)],
        [("path", rect(1, 1, 6, 4), False)],
        [1, 1, 7, 5],
        24,
        0,
        1,
        "16+16-8",
    ),
    (
        "F013",
        "two-region-holes",
        ["%ADD10C,.1*%", "D10*", "G01*"]
        + rect_region(0, 0, 10, 8)
        + ["%LPC*%"]
        + rect_region(1, 1, 2, 2)
        + rect_region(6, 2, 3, 4),
        [
            ("path", rect(0, 0, 10, 8), False),
            ("path", rect(1, 1, 2, 2), True),
            ("path", rect(6, 2, 3, 4), True),
        ],
        [0, 0, 10, 8],
        64,
        2,
        1,
        "80-4-12",
    ),
    (
        "F014",
        "nested-island",
        ["%ADD10C,.1*%", "D10*", "G01*"]
        + rect_region(0, 0, 10, 10)
        + ["%LPC*%"]
        + rect_region(2, 2, 6, 6)
        + ["%LPD*%"]
        + rect_region(4, 4, 2, 2),
        [
            ("path", rect(0, 0, 10, 10), False),
            ("path", rect(2, 2, 6, 6), True),
            ("path", rect(4, 4, 2, 2), False),
        ],
        [0, 0, 10, 10],
        68,
        1,
        2,
        "100-36+4",
    ),
    (
        "F015",
        "clear-before-dark",
        [
            "%ADD10C,2*%",
            "%ADD11R,4X4*%",
            "%LPC*%",
            "D10*",
            coord(5, 5),
            "%LPD*%",
            "D11*",
            coord(5, 5),
        ],
        [("path", rect(3, 3, 4, 4), False)],
        [3, 3, 7, 7],
        16,
        0,
        1,
        "clear empty set, then 4*4",
    ),
    (
        "F016",
        "circular-region",
        [
            "%ADD10C,.1*%",
            "D10*",
            "G75*",
            "G03*",
            "G36*",
            coord(2, 0, 2),
            "X-2000000Y0I-2000000J0D01*",
            "X2000000Y0I2000000J0D01*",
            "G37*",
        ],
        [("circle", (0, 0, 2), False)],
        [-2, -2, 2, 2],
        4 * math.pi,
        0,
        1,
        "pi*2^2",
    ),
    (
        "F017",
        "single-quadrant",
        [
            "%ADD10C,1*%",
            "D10*",
            "G74*",
            "G03*",
            coord(4, 0, 2),
            "X0Y4000000I4000000J0D01*",
        ],
        [("path", curved_stroke(4, 0, math.pi / 2, 1), False)],
        [-0.5, -0.5, 4.5, 4.5],
        9 * math.pi / 4,
        0,
        1,
        "same physical quarter stroke as F008; G74 unsigned offsets",
    ),
    (
        "F018",
        "near-tangent-hole",
        [
            "%ADD10C,4*%",
            "%ADD11C,2*%",
            "D10*",
            coord(0, 0),
            "%LPC*%",
            "D11*",
            coord(0.99, 0),
        ],
        [("circle", (0, 0, 2), False), ("circle", (0.99, 0, 1), True)],
        [-2, -2, 2, 2],
        3 * math.pi,
        1,
        1,
        "pi*(2^2-1^2); minimum gap 0.01 mm",
    ),
    (
        "F019",
        "small-gap",
        ["%ADD10R,2X2*%", "D10*", coord(1, 1), coord(3.001, 1)],
        [("path", rect(0, 0, 2, 2), False), ("path", rect(2.001, 0, 2, 2), False)],
        [0, 0, 4.001, 2],
        8,
        0,
        2,
        "two disjoint 2*2 rectangles; gap 0.001 mm",
    ),
]


def svg_path(points, reverse=False):
    # DXF bulge determines exact centre/radius; SVG uses that same analytic reference data.
    points = list(points)
    if reverse:
        points = [
            (p[0], p[1], -points[(i - 1) % len(points)][2])
            for i, p in reversed(list(enumerate(points)))
        ]
    path = f"M {points[0][0]} {points[0][1]}"
    for p, q in zip(points, points[1:] + points[:1]):
        if p[2] == 0:
            path += f" L {q[0]} {q[1]}"
        else:
            chord = math.hypot(q[0] - p[0], q[1] - p[1])
            radius = chord * (1 + p[2] ** 2) / (4 * abs(p[2]))
            path += f" A {radius} {radius} 0 {int(abs(p[2]) > 1)} {int(p[2] > 0)} {q[0]} {q[1]}"
    return path + " Z"


index = []
for fid, name, commands, contours, bounds, area, holes, components, formula in fixtures:
    source = (
        f"G04 Independent M03 fixture {fid} {name}*\n%FSLAX36Y36*%\n%MOMM*%\n"
        + "\n".join(commands)
        + "\nM02*\n"
    )
    (DEST / f"{fid.lower()}.gbr").write_text(source, encoding="utf8", newline="\n")
    expected = {
        "fixture_id": fid,
        "name": name,
        "units": "mm",
        "bounds_mm": bounds,
        "area_mm2": area,
        "holes": holes,
        "components": components,
        "contours": len(contours),
        "derivation": formula,
        "tolerance_mm": 0.005,
        "area_tolerance_mm2": 0.05,
        "review_status": "draft",
        "reference_contours": contours,
    }
    (DEST / f"{fid.lower()}.json").write_text(
        json.dumps(expected, indent=2) + "\n", encoding="utf8", newline="\n"
    )
    doc = ezdxf.new("R2013", setup=True)
    doc.units = 4
    doc.header["$TDCREATE"] = 2451544.5
    doc.header["$TDUPDATE"] = 2451544.5
    doc.header["$FINGERPRINTGUID"] = "{00000000-0000-0000-0000-000000000000}"
    doc.header["$VERSIONGUID"] = "{00000000-0000-0000-0000-000000000000}"
    paths = []
    for kind, data, hole in contours:
        if kind == "circle":
            x, y, r = data
            doc.modelspace().add_circle((x, y), r)
            paths.append(
                f"M {x - r} {y} A {r} {r} 0 1 1 {x + r} {y} A {r} {r} 0 1 1 {x - r} {y} Z"
            )
        else:
            points = list(data)
            if hole:
                points = [
                    (p[0], p[1], -points[(i - 1) % len(points)][2])
                    for i, p in reversed(list(enumerate(points)))
                ]
            doc.modelspace().add_lwpolyline(points, format="xyb", close=True)
            paths.append(svg_path(data))
    assert not doc.audit().has_errors
    for class_name in (
        *REQUIRED_CLASSES.get(doc.dxfversion, REQ_R2004),
        "ACDBPLACEHOLDER",
        "LAYOUT",
    ):
        doc.classes.add_class(class_name)
    dxf = DEST / f"{fid.lower()}-analytical.dxf"
    doc.saveas(dxf)
    dxf.write_text(dxf.read_text(), encoding="utf8", newline="\n")
    x0, y0, x1, y1 = bounds
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{x1 - x0}mm" height="{y1 - y0}mm" viewBox="{x0} {-y1} {x1 - x0} {y1 - y0}"><path transform="scale(1,-1)" fill="black" fill-rule="evenodd" d="{" ".join(paths)}"/></svg>\n'
    (DEST / f"{fid.lower()}-analytical.svg").write_text(
        svg, encoding="utf8", newline="\n"
    )
    index.append(
        {
            "id": fid,
            "name": name,
            "source": f"{fid.lower()}.gbr",
            "expected": f"{fid.lower()}.json",
        }
    )
(DEST / "index.json").write_text(
    json.dumps(index, indent=2) + "\n", encoding="utf8", newline="\n"
)
print("Created 13 independently specified draft fixtures; no fixture approved.")

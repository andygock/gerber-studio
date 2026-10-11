"""Authored Ucamco 2026.05 programmes and analytical truth; no production imports."""

import json, math, subprocess
from pathlib import Path
import ezdxf

root = Path(__file__).resolve().parents[2]
dest = root / "artifacts/m06-candidate"
dest.mkdir(parents=True, exist_ok=True)


def rect(x0, y0, x1, y1, hole=False):
    return ["path", [[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], hole]


def circle(x, y, r, hole=False):
    return ["circle", [x, y, r], hole]


def poly(points, hole=False):
    return ["path", [[x, y, 0] for x, y in points], hole]


header = "%FSLAX36Y36*%\n%MOMM*%\n"


def source(body):
    return header + body + "\nM02*\n"


cases = []


def add(n, name, body, bounds, area, holes, components, contours, derivation):
    cases.append(
        {
            "fixture_id": f"F{n:03}",
            "name": name,
            "source": source(body),
            "bounds_mm": bounds,
            "area_mm2": area,
            "holes": holes,
            "components": components,
            "reference_contours": contours,
            "derivation": derivation,
            "tolerance_mm": 0.005,
            "area_tolerance_mm2": 0.08,
            "review_status": "draft",
            "units": "mm",
        }
    )


ring = "%AMRing*1,1,4,0,0*1,0,2,0,0*%\n%ADD10Ring*%\nD10*\nX5000000Y5000000D03*"
add(
    20,
    "macro-ring",
    ring,
    [3, 3, 7, 7],
    3 * math.pi,
    1,
    1,
    [circle(5, 5, 2), circle(5, 5, 1, True)],
    "pi*(2^2-1^2); clear primitive local to aperture",
)
add(
    21,
    "macro-expressions",
    "%AMExpr*$3=$1x2+$2/2*1,1,$3,0,0*21,1,2,2,6,$9,0*%\n%ADD10Expr,2X4*%\nD10*\nX0Y0D03*",
    [-3, -3, 7, 3],
    9 * math.pi + 4,
    0,
    2,
    [circle(0, 0, 3), rect(5, -1, 7, 1)],
    "$3=2*2+4/2=6; undefined $9=0; circle plus separate square",
)
add(
    22,
    "macro-vector-line",
    "%AMVector*20,1,1,0,0,3,4,0*%\n%ADD10Vector*%\nD10*\nX0Y0D03*",
    [-0.4, -0.3, 3.4, 4.3],
    5,
    0,
    1,
    [poly([(0.4, -0.3), (3.4, 3.7), (2.6, 4.3), (-0.4, 0.3)])],
    "length sqrt(3^2+4^2)=5 times width 1; rectangular ends",
)
add(
    23,
    "macro-centre-line",
    "%AMCentre*21,1,4,2,2,0,90*%\n%ADD10Centre*%\nD10*\nX0Y0D03*",
    [-1, 0, 1, 4],
    8,
    0,
    1,
    [rect(-1, 0, 1, 4)],
    "rotate entire primitive including centre around macro origin",
)
add(
    24,
    "macro-outline",
    "%AMOutline*4,1,3,0,0,4,0,0,3,0,0,0*%\n%ADD10Outline*%\nD10*\nX0Y0D03*",
    [0, 0, 4, 3],
    6,
    0,
    1,
    [poly([(0, 0), (4, 0), (0, 3)])],
    "triangle 4*3/2, explicitly closed source",
)
diamond = poly([(2, 0), (0, 2), (-2, 0), (0, -2)])
add(
    25,
    "macro-polygon",
    "%AMPolygon*5,1,4,0,0,4,0*%\n%ADD10Polygon*%\nD10*\nX0Y0D03*",
    [-2, -2, 2, 2],
    8,
    0,
    1,
    [diamond],
    "regular quadrilateral circumscribed diameter 4; diagonals 4 and 4",
)
a = 0.5
R = 3
r = 2
o = math.sqrt(R * R - a * a)
i = math.sqrt(r * r - a * a)
bo = math.tan((math.pi / 2 - 2 * math.asin(a / R)) / 4)
bi = -math.tan((math.pi / 2 - 2 * math.asin(a / r)) / 4)
thermal = []
for q in range(4):
    angle = q * math.pi / 2
    c = math.cos(angle)
    s = math.sin(angle)
    thermal.append(
        [
            "path",
            [
                [x * c - y * s, x * s + y * c, b]
                for x, y, b in [(o, a, bo), (a, o, 0), (a, i, bi), (i, a, 0)]
            ],
            False,
        ]
    )
thermal_area = math.pi * (R * R - r * r) - 4 * (
    a * o + R * R * math.asin(a / R) - a * i - r * r * math.asin(a / r)
)
add(
    26,
    "macro-thermal",
    "%AMThermal*7,0,0,6,4,1,0*%\n%ADD10Thermal*%\nD10*\nX0Y0D03*",
    [-o, -o, o, o],
    thermal_area,
    0,
    4,
    thermal,
    "annulus minus two axis strips; exact circular segments and four disconnected quadrants",
)
capsule = ["path", [[4, 4, 0], [6, 4, 1], [6, 6, 0], [4, 6, 1]], False]
add(
    27,
    "standard-obround",
    "%ADD10O,4X2*%\nD10*\nX5000000Y5000000D03*",
    [3, 4, 7, 6],
    4 + math.pi,
    0,
    1,
    [capsule],
    "2*2 rectangle plus unit-radius disk",
)
k = math.sqrt(2)
square = rect(-k, -k, k, k)
add(
    28,
    "standard-polygon",
    "%ADD10P,4X4X45*%\nD10*\nX0Y0D03*",
    [-k, -k, k, k],
    8,
    0,
    1,
    [square],
    "four vertices radius 2 rotated 45 degrees",
)
add(
    29,
    "standard-hole",
    "%ADD10C,4X2*%\nD10*\nX0Y0D03*",
    [-2, -2, 2, 2],
    3 * math.pi,
    1,
    1,
    [circle(0, 0, 2), circle(0, 0, 1, True)],
    "standard circular hole, pi*(4-1)",
)
block = "%ADD10R,4X4*%\n%ADD11R,2X2*%\n%ABD12*%\nD10*\nX0Y0D03*\n%LPC*%\nD11*\nX0Y0D03*\n%AB*%"
add(
    30,
    "block-polarity",
    block + "\n%LPD*%\nD12*\nX5000000Y5000000D03*\nX10000000Y5000000D03*",
    [3, 3, 12, 7],
    24,
    2,
    2,
    [
        rect(3, 3, 7, 7),
        rect(4, 4, 6, 6, True),
        rect(8, 3, 12, 7),
        rect(9, 4, 11, 6, True),
    ],
    "two copies of 16-4; ordered contained polarity",
)
add(
    31,
    "clear-block-inversion",
    block + "\n%ADD13R,20X10*%\n%LPD*%\nD13*\nX0Y0D03*\n%LPC*%\nD12*\nX0Y0D03*",
    [-10, -5, 10, 5],
    188,
    1,
    2,
    [rect(-10, -5, 10, 5), rect(-2, -2, 2, 2, True), rect(-1, -1, 1, 1)],
    "200 - 16 + 4; clear block flash recursively toggles contained polarities",
)
add(
    32,
    "nested-block",
    "%ADD10C,1*%\n%ABD11*%\n%ABD12*%\nD10*\nX1000000Y0D03*\n%AB*%\nD12*\nX1000000Y0D03*\n%AB*%\nD11*\nX10000000Y10000000D03*",
    [11.5, 9.5, 12.5, 10.5],
    math.pi / 4,
    0,
    1,
    [circle(12, 10, 0.5)],
    "nested translated offsets 1+1+10; diameter 1",
)
asymmetric = "%ADD10R,2X1*%\n%ABD11*%\nD10*\nX1000000Y2000000D03*\n%AB*%\nD11*"
add(
    33,
    "loaded-transforms",
    asymmetric
    + "\n%LMX*%\n%LR90*%\n%LS2*%\nX10000000Y10000000D03*\n%LMN*%\n%LR0*%\n%LS1*%\nX20000000Y10000000D03*",
    [5, 6, 22, 12.5],
    10,
    0,
    2,
    [rect(5, 6, 7, 10), rect(20, 11.5, 22, 12.5)],
    "mirror X, rotate 90, scale 2; transforms absolute and centred on aperture origin",
)
add(
    34,
    "region-transform-exclusion",
    "%ADD10C,4*%\n%LMX*%\n%LR90*%\n%LS2*%\nG36*\nX0Y0D02*\nX2000000Y0D01*\nX2000000Y1000000D01*\nX0Y1000000D01*\nX0Y0D01*\nG37*\nD10*\nX10000000Y10000000D03*",
    [0, 0, 14, 14],
    2 + 16 * math.pi,
    0,
    2,
    [rect(0, 0, 2, 1), circle(10, 10, 4)],
    "loaded aperture transforms leave region coordinates unchanged",
)
add(
    35,
    "step-repeat",
    "%ADD10R,2X1*%\nD10*\n%SRX2Y2I4J3*%\nX1000000Y1000000D03*\n%SR*%",
    [0, 0.5, 6, 4.5],
    8,
    0,
    4,
    [
        rect(0, 0.5, 2, 1.5),
        rect(0, 3.5, 2, 4.5),
        rect(4, 0.5, 6, 1.5),
        rect(4, 3.5, 6, 4.5),
    ],
    "four independent rectangles; I/J in source units, Y copies before X",
)
add(
    36,
    "repeat-polarity-order",
    "%ADD10R,4X4*%\n%ADD11R,1X1*%\n%SRX2Y1I2J0*%\nD10*\n%LPD*%\nX0Y0D03*\nD11*\n%LPC*%\nX0Y0D03*\n%SR*%",
    [-2, -2, 4, 2],
    22.5,
    2,
    1,
    [
        rect(-2, -2, 4, 2),
        rect(-0.5, -0.5, 0, 0.5, True),
        rect(1.5, -0.5, 2.5, 0.5, True),
    ],
    "replicate ordered dark/clear objects, 24 - 0.5 - 1; not all dark then all clear",
)
attrs = "%TF.FileFunction,Copper,L1,Top*%\n%TA.AperFunction,ComponentPad*%\n%ADD10C,2*%\n%TA.AperFunction,ViaPad*%\n%ADD11C,2*%\n%TO.N,N1*%\n%TO.P,U1,1*%\nD10*\nX0Y0D03*\n%TO.N,N2*%\nD11*\nX4000000Y0D03*\n%TD.N*%\nD10*\nX8000000Y0D03*\n%TD*%\nX12000000Y0D03*"
add(
    37,
    "attribute-snapshots",
    attrs,
    [-1, -1, 13, 1],
    4 * math.pi,
    0,
    4,
    [circle(x, 0, 1) for x in [0, 4, 8, 12]],
    "four diameter-2 circles; attributes change metadata only, prior object snapshots immutable",
)
add(
    38,
    "macro-hole-isolation",
    "%ADD11R,6X6*%\nD11*\nX5000000Y5000000D03*\n" + ring,
    [2, 2, 8, 8],
    36,
    0,
    1,
    [rect(2, 2, 8, 8)],
    "macro clear primitive does not erase existing underlying rectangle",
)
add(
    39,
    "rectangle-hole",
    "%ADD10R,4X2X1*%\nD10*\nX0Y0D03*",
    [-2, -1, 2, 1],
    8 - math.pi / 4,
    1,
    1,
    [rect(-2, -1, 2, 1), circle(0, 0, 0.5, True)],
    "4*2 minus radius-.5 circular hole",
)
add(
    40,
    "polygon-hole",
    "%ADD10P,4X4X45X1*%\nD10*\nX0Y0D03*",
    [-k, -k, k, k],
    8 - math.pi / 4,
    1,
    1,
    [square, circle(0, 0, 0.5, True)],
    "rotated quadrilateral area 8 minus circular hole",
)
add(
    41,
    "obround-hole",
    "%ADD10O,4X2X1*%\nD10*\nX5000000Y5000000D03*",
    [3, 4, 7, 6],
    4 + 3 * math.pi / 4,
    1,
    1,
    [capsule, circle(5, 5, 0.5, True)],
    "capsule 4+pi minus pi/4",
)


def path_d(c):
    kind, v, _ = c
    if kind == "circle":
        x, y, r = v
        return (
            f"M {x - r} {y} A {r} {r} 0 1 1 {x + r} {y} A {r} {r} 0 1 1 {x - r} {y} Z"
        )
    d = f"M {v[0][0]} {v[0][1]}"
    for (x, y, b), (u, w, _) in zip(v, v[1:] + v[:1]):
        if b:
            radius = math.hypot(u - x, w - y) * (1 + b * b) / (4 * abs(b))
            d += f" A {radius} {radius} 0 {int(abs(4 * math.atan(b)) > math.pi)} {int(b > 0)} {u} {w}"
        else:
            d += f" L {u} {w}"
    return d + " Z"


for case in cases:
    stem = case["fixture_id"].lower()
    (dest / f"{stem}.gbr").write_text(case.pop("source"), newline="\n")
    case["contours"] = len(case["reference_contours"])
    (dest / f"{stem}.json").write_text(json.dumps(case, indent=2) + "\n", newline="\n")
    x0, y0, x1, y1 = case["bounds_mm"]
    d = " ".join(map(path_d, case["reference_contours"]))
    (dest / f"{stem}-analytical.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{x1 - x0}mm" height="{y1 - y0}mm" viewBox="{x0} {-y1} {x1 - x0} {y1 - y0}"><g transform="scale(1,-1)"><path fill="black" fill-rule="evenodd" d="{d}"/></g></svg>\n',
        newline="\n",
    )
    doc = ezdxf.new("R2013")
    doc.units = 4
    for kind, v, hole in case["reference_contours"]:
        if kind == "circle":
            doc.modelspace().add_circle(v[:2], v[2])
        else:
            doc.modelspace().add_lwpolyline(v, format="xyb", close=True)
    target = dest / f"{stem}-analytical.dxf"
    doc.saveas(target)
    target.write_bytes(target.read_bytes().replace(b"\r\n", b"\n"))
    audit = ezdxf.readfile(target).audit()
    assert not audit.errors and not audit.fixes
    flat = header
    circles = [
        (index, v, hole)
        for index, (kind, v, hole) in enumerate(case["reference_contours"])
        if kind == "circle"
    ]
    for index, v, hole in circles:
        flat += f"%ADD{index + 10}C,{2 * v[2]:.6f}*%\n"

    def coordinate(x):
        return str(round(x * 1000000))

    for index, (kind, v, hole) in enumerate(case["reference_contours"]):
        flat += "%LPC*%\n" if hole else "%LPD*%\n"
        if kind == "circle":
            flat += f"D{index + 10}*\nX{coordinate(v[0])}Y{coordinate(v[1])}D03*\n"
        else:
            flat += (
                "G75*\nG36*\n" + f"X{coordinate(v[0][0])}Y{coordinate(v[0][1])}D02*\n"
            )
            for (x, y, b), (u, w, _) in zip(v, v[1:] + v[:1]):
                if b:
                    dx = u - x
                    dy = w - y
                    factor = (1 - b * b) / (4 * b)
                    ox = dx / 2 - dy * factor
                    oy = dy / 2 + dx * factor
                    flat += f"G{3 if b > 0 else 2}*\nX{coordinate(u)}Y{coordinate(w)}I{coordinate(ox)}J{coordinate(oy)}D01*\n"
                else:
                    flat += f"G01*\nX{coordinate(u)}Y{coordinate(w)}D01*\n"
            flat += "G37*\n"
    (dest / f"{stem}-expanded.gbr").write_text(flat + "M02*\n", newline="\n")
    # Fixed independent physical frame avoids using the viewer's own auto-fit as truth.
    margin = 1
    dpi = 1016
    pixels_per_mm = 40
    for suffix in ["", "-expanded"]:
        args = [
            r"C:\Program Files\gerbv\bin\gerbv.exe",
            "--export=png",
            f"--output={dest / stem}{suffix}-gerbv.png",
            f"--dpi={dpi}",
            "--border=0",
            "--background=#000000",
            "--foreground=#ffffffff",
            "--antialias",
            f"--origin={(x0 - margin) / 25.4:.6f}x{(y0 - margin) / 25.4:.6f}",
            f"--window={math.ceil((x1 - x0 + 2 * margin) * pixels_per_mm)}x{math.ceil((y1 - y0 + 2 * margin) * pixels_per_mm)}",
            str(dest / f"{stem}{suffix}.gbr"),
        ]
        result = subprocess.run(args, capture_output=True, text=True, timeout=30)
        (dest / f"{stem}{suffix}-gerbv.log").write_text(result.stdout + result.stderr)
        assert (
            result.returncode == 0 and (dest / f"{stem}{suffix}-gerbv.png").exists()
        ), (stem, result.stderr)
print(
    "Generated",
    len(cases),
    "independent authored cases, analytical SVG/DXF, and gerbv cross-renders; approval pending comparisons.",
)

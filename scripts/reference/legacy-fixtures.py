"""Independent legacy mathematics and reference artefacts; no production imports."""

import json, math, hashlib, subprocess
from pathlib import Path
import ezdxf

root = Path(__file__).resolve().parents[2]
out = root / "tests/fixtures/legacy"
out.mkdir(exist_ok=True)
manifest_path = root / "tests/fixtures/manifest.json"
manifest = json.loads(manifest_path.read_text(encoding="utf8"))
if any(f["path"].startswith("legacy/") for f in manifest["reference_files"]):
    raise SystemExit("Refuse to overwrite registered legacy references")
header = "%FSLAX36Y36*%\n%MOMM*%\n"
cases = []


def circle(x, y, r, depth=0):
    return {"kind": "circle", "centre": [x, y], "radius": r, "depth": depth}


def path(points, depth=0):
    return {
        "kind": "path",
        "vertices": [[*p, 0] if len(p) == 2 else list(p) for p in points],
        "depth": depth,
    }


def rect(x0, y0, x1, y1, depth=0):
    return path([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], depth)


def add(
    n,
    name,
    body,
    area,
    bounds,
    components,
    holes,
    contours,
    derivation,
    options=None,
    custom_svg=None,
    flat=None,
    tolerance=0.005,
    area_tolerance=1e-7,
    raw=False,
):
    source = body if raw else header + body + "\nM02*\n"
    cases.append(
        dict(
            id=f"L{n:03}",
            name=name,
            source=source,
            area_mm2=area,
            bounds_mm=bounds,
            components=components,
            holes=holes,
            reference_contours=contours,
            derivation=derivation,
            options=options or {},
            custom_svg=custom_svg,
            flat_source=flat,
            tolerance_mm=tolerance,
            area_tolerance_mm2=area_tolerance,
        )
    )


add(
    1,
    "modifier-and-local-reassignment",
    "%AMMutable*$1=$1+2*$1=$1x2*1,1,$1,0,0*%\n%ADD10Mutable,2*%D10*X5000000Y4000000D03*",
    16 * math.pi,
    [1, 0, 9, 8],
    1,
    0,
    [circle(5, 4, 4)],
    "(2+2)*2 = diameter 8; radius 4; assignments evaluate RHS against previous value",
    flat=header + "%ADD10C,8*%D10*X5000000Y4000000D03*M02*",
)
add(
    2,
    "neutral-codes-and-stops",
    "%FSLAX36Y36*%G70*G90*%INlegacy-test*%%IPPOS*%%ASAXBY*%%ADD10C,.2*%G54D10*G74*M01*%LNfiducial*%G55X1000000Y500000D03*M00*",
    math.pi * 2.54**2,
    [22.86, 10.16, 27.94, 15.24],
    1,
    0,
    [circle(25.4, 12.7, 2.54)],
    "Historical inch/absolute and stop codes; no-op selection/flash prefixes; names metadata only",
    raw=True,
    flat=header + "%ADD10C,5.08*%D10*X25400000Y12700000D03*M02*",
)
add(
    3,
    "unit-and-notation-switches",
    "%FSLAX36Y36*%G71*%ADD10C,.5*%G54D10*G91*X1000000Y2000000D03*X2000000Y-1000000D03*M02*",
    math.pi / 8,
    [0.75, 0.75, 3.25, 2.25],
    2,
    0,
    [circle(1, 2, 0.25), circle(3, 1, 0.25)],
    "Incremental (1,2)+(2,-1)=(3,1), mm from G71",
    raw=True,
    flat=header + "%ADD10C,.5*%D10*X1000000Y2000000D03*X3000000Y1000000D03*M02*",
)
legacy = "%IR90*%%OFA1B-2*%%SFA2B3*%%MIA1B0*%%ASAYBX*%"
add(
    4,
    "coordinate-only-transform-order",
    legacy + "%ADD10R,2X1*%D10*X2000000Y3000000D03*",
    2,
    [-7.5, -4, -6.5, -2],
    1,
    0,
    [rect(-7.5, -4, -6.5, -2)],
    "(2,3)->MI(-2,3)->SF(-4,9)->OF(-3,7)->IR(-7,-3); IR rotates 2x1 aperture to 1x2. AS only device mapping.",
    flat=header + "%ADD10R,1X2*%D10*X-7000000Y-3000000D03*M02*",
)
add(
    5,
    "macro-offset-not-coordinate-scaled",
    legacy + "%AMOffset*1,1,1,1,2*%%ADD10Offset*%D10*X2000000Y3000000D03*",
    math.pi / 4,
    [-9.5, -2.5, -8.5, -1.5],
    1,
    0,
    [circle(-9, -2, 0.5)],
    "MI/SF placement (-4,9), unscaled aperture offset +(1,2), OF +(1,-2), IR90 => (-9,-2)",
    flat=header + "%ADD10C,1*%D10*X-9000000Y-2000000D03*M02*",
)
add(
    6,
    "repeat-distance-not-coordinate-scaled",
    "%MIA1B0*%%SFA2B3*%%ADD10C,1*%D10*%SRX2Y1I5J0*%X2000000Y3000000D03*%SR*%",
    math.pi / 2,
    [-4.5, 8.5, 1.5, 9.5],
    2,
    0,
    [circle(-4, 9, 0.5), circle(1, 9, 0.5)],
    "Coordinate centre becomes (-4,9); repeat step remains +5 mm; aperture diameter remains 1",
    flat=header + "%ADD10C,1*%D10*X-4000000Y9000000D03*X1000000Y9000000D03*M02*",
)
add(
    7,
    "circle-rectangular-hole",
    "%ADD10C,4X2X1*%D10*X0Y0D03*",
    4 * math.pi - 2,
    [-2, -2, 2, 2],
    1,
    1,
    [circle(0, 0, 2), rect(-1, -0.5, 1, 0.5, 1)],
    "Disc area 4pi minus axis-aligned rectangle 2x1",
)
a = math.sqrt(2)
add(
    8,
    "polygon-rotation-fixed-rectangular-hole",
    "%ADD10P,4X4X45X1X.5*%D10*X0Y0D03*",
    7.5,
    [-a, -a, a, a],
    1,
    1,
    [rect(-a, -a, a, a), rect(-0.5, -0.25, 0.5, 0.25, 1)],
    "Inscribed quadrilateral radius 2, rotation45 creates square side2sqrt2, area8; hole not rotated by polygon modifier",
)
add(
    9,
    "rectangle-rectangular-hole",
    "%ADD10R,4X3X2X1*%D10*X0Y0D03*",
    10,
    [-2, -1.5, 2, 1.5],
    1,
    1,
    [rect(-2, -1.5, 2, 1.5), rect(-1, -0.5, 1, 0.5, 1)],
    "4*3-2*1=10",
)
add(
    10,
    "obround-rectangular-hole",
    "%ADD10O,4X2X2X1*%D10*X0Y0D03*",
    2 + math.pi,
    [-2, -1, 2, 1],
    1,
    1,
    [path([(-1, -1, 0), (1, -1, 1), (1, 1, 0), (-1, 1, 1)]), rect(-1, -0.5, 1, 0.5, 1)],
    "Spine rectangle2x2 plus two radius1 semicircles minus2x1 hole",
)
add(
    11,
    "fixed-rectangle-linear-sweep",
    "%ADD10R,2X1*%D10*X0Y0D02*G01X3000000Y4000000D01*",
    13,
    [-1, -0.5, 4, 4.5],
    1,
    0,
    [path([(-1, -0.5), (1, -0.5), (4, 3.5), (4, 4.5), (2, 4.5), (-1, 0.5)])],
    "Minkowski sweep area width*height + abs(dx)*height + abs(dy)*width = 2+3+8",
)
b = math.tan(math.pi / 8)
add(
    12,
    "fixed-rectangle-quarter-arc-sweep",
    "%ADD10R,2X1*%D10*X4000000Y0D02*G75*G03X0Y4000000I-4000000J0D01*",
    14,
    [-1, -0.5, 5, 4.5],
    1,
    0,
    [
        path(
            [
                (5, -0.5, 0),
                (5, 0.5, b),
                (1, 4.5, 0),
                (-1, 4.5, 0),
                (-1, 3.5, -b),
                (3, -0.5, 0),
            ]
        )
    ],
    "Quarter-circle monotone sweep: 2+4*1+4*2=14; outer/inner quarter-circle sectors cancel",
    area_tolerance=0.025,
    flat=header
    + "%ADD10C,1*%D10*G75*G36*X5000000Y-500000D02*Y500000D01*G03X1000000Y4500000I-4000000J0D01*G01X-1000000D01*Y3500000D01*G02X3000000Y-500000I0J-4000000D01*G01X5000000D01*G37*M02*",
)


# Independent Simpson quadrature for ellipse length; repeated at doubled resolution.
def ellipse_length(n):
    h = (math.pi / 2) / n
    f = lambda t: math.hypot(4 * math.sin(t), 2 * math.cos(t))
    return (
        h
        / 3
        * (
            f(0)
            + f(math.pi / 2)
            + sum((4 if i % 2 else 2) * f(i * h) for i in range(1, n))
        )
    )


length = ellipse_length(10000)
assert abs(length - ellipse_length(20000)) < 1e-10
svg_ellipse_stroke = '<path d="M4 0 A4 2 0 0 1 0 2" fill="none" stroke="black" stroke-width="1" stroke-linecap="round"/>'
add(
    13,
    "coordinate-scaled-elliptical-circular-stroke",
    "%SFA2B1*%%ADD10C,1*%D10*X2000000Y0D02*G75*G03X0Y2000000I-2000000J0D01*",
    length + math.pi / 4,
    [-0.5, -0.5, 4.5, 2.5],
    1,
    0,
    [],
    "Area of radius-.5 offset tube: 2r*elliptic arc length+pi*r^2; independent doubled Simpson quadrature",
    custom_svg=svg_ellipse_stroke,
    area_tolerance=0.03,
    flat=header
    + "%ADD10C,1*%D10*X4000000Y0D02*G01*"
    + "".join(
        f"X{round(4 * math.cos(i * math.pi / 2000) * 1e6)}Y{round(2 * math.sin(i * math.pi / 2000) * 1e6)}D01*"
        for i in range(1, 1001)
    )
    + "M02*",
)
add(
    14,
    "coordinate-scaled-region-and-image-rotation",
    "%SFA2B1*%%IR90*%%ADD10C,0*%D10*G75*G36*X2000000Y0D02*G03X2000000Y0I-2000000J0D01*G37*",
    8 * math.pi,
    [-2, -4, 2, 4],
    1,
    0,
    [],
    "Circle region radius2 scaled coordinateX2 only then IR90: ellipse axes2,4, area8pi",
    custom_svg='<ellipse cx="0" cy="0" rx="2" ry="4"/>',
    area_tolerance=0.04,
    flat=header
    + "%ADD10C,1*%D10*G36*X2000000Y0D02*"
    + "".join(
        f"X{round(2 * math.cos(i * math.pi / 1800) * 1e6)}Y{round(4 * math.sin(i * math.pi / 1800) * 1e6)}D01*"
        for i in range(1, 3601)
    )
    + "G37*M02*",
)
add(
    15,
    "moire-separated-rings",
    "%AMRings*6,0,0,6,.5,.5,2,0,0,0*%%ADD10Rings*%D10*X0Y0D03*",
    4.5 * math.pi,
    [-3, -3, 3, 3],
    2,
    2,
    [circle(0, 0, 3), circle(0, 0, 2.5, 1), circle(0, 0, 2), circle(0, 0, 1.5, 1)],
    "pi*(9-6.25+4-2.25)=4.5pi; crosshair suppressed",
    flat=header
    + "%ADD10C,6*%%ADD11C,5*%%ADD12C,4*%%ADD13C,3*%D10*X0Y0D03*%LPC*%D11*X0Y0D03*%LPD*%D12*X0Y0D03*%LPC*%D13*X0Y0D03*M02*",
)
add(
    16,
    "moire-inner-disc",
    "%AMDisc*6,0,0,4,1.5,0,2,0,0,0*%%ADD10Disc*%D10*X0Y0D03*",
    4 * math.pi,
    [-2, -2, 2, 2],
    1,
    0,
    [circle(0, 0, 2)],
    "Ring(2,.5) joined with final disc radius.5, gap0; union whole disc radius2",
    flat=header + "%ADD10C,4*%D10*X0Y0D03*M02*",
)
h = 0.1
cross = lambda r: (
    4 * (h * math.sqrt(r * r - h * h) + r * r * math.asin(h / r)) - 4 * h * h
)
area = (
    4.5 * math.pi
    + (2 * 8 * 0.2 - 0.2**2)
    - (cross(3) - cross(2.5) + cross(2) - cross(1.5))
)
svg_moire = '<g transform="rotate(90)"><g transform="translate(2,1)"><path fill-rule="evenodd" d="M3 0 A3 3 0 1 0 -3 0 A3 3 0 1 0 3 0 Z M2.5 0 A2.5 2.5 0 1 0 -2.5 0 A2.5 2.5 0 1 0 2.5 0 Z M2 0 A2 2 0 1 0 -2 0 A2 2 0 1 0 2 0 Z M1.5 0 A1.5 1.5 0 1 0 -1.5 0 A1.5 1.5 0 1 0 1.5 0 Z"/><rect x="-4" y="-.1" width="8" height=".2"/><rect x="-.1" y="-4" width=".2" height="8"/></g></g>'
add(
    17,
    "moire-crosshair-origin-rotation",
    "%AMMoire*6,2,1,6,.5,.5,2,.2,8,90*%%ADD10Moire*%D10*X0Y0D03*",
    area,
    [-5, -2, 3, 6],
    1,
    8,
    [],
    "Two annuli plus cross rectangles minus analytically integrated strip intersections; 8 quadrant holes; rotate around macro origin",
    custom_svg=svg_moire,
    area_tolerance=0.06,
    flat=header
    + "%ADD10C,6*%%ADD11C,5*%%ADD12C,4*%%ADD13C,3*%%ADD14R,8X.2*%%ADD15R,.2X8*%D10*X-1000000Y2000000D03*%LPC*%D11*X-1000000Y2000000D03*%LPD*%D12*X-1000000Y2000000D03*%LPC*%D13*X-1000000Y2000000D03*%LPD*%D14*X-1000000Y2000000D03*D15*X-1000000Y2000000D03*M02*",
)
add(
    18,
    "legacy-vector-code2",
    "%AMVector*2,1,1,0,0,3,4,90*%%ADD10Vector*%D10*X0Y0D03*",
    5,
    [-4.3, -0.4, 0.3, 3.4],
    1,
    0,
    [path([(0.3, 0.4), (-3.7, 3.4), (-4.3, 2.6), (-0.3, -0.4)])],
    "Vector length5*width1; rotate all four corners90 about origin",
    flat=header + "%AMVector*20,1,1,0,0,3,4,90*%%ADD10Vector*%D10*X0Y0D03*M02*",
)
add(
    19,
    "lower-left-code22",
    "%AMLower*22,1,4,2,1,2,90*%%ADD10Lower*%D10*X0Y0D03*",
    8,
    [-4, 1, -2, 5],
    1,
    0,
    [rect(-4, 1, -2, 5)],
    "Rotate lower-left rectangle corners(1,2),(5,2),(5,4),(1,4) around origin",
    flat=header + "%ADD10R,2X4*%D10*X-3000000Y3000000D03*M02*",
)
add(
    20,
    "historical-repeat-conventions",
    header
    + "%ADD10C,1*%D10*%SRX1Y1I0J0*%%SRX2Y1I3J0*%X0Y0D03*%SRX2Y1I5J0*%X10000000Y0D03*M00*",
    math.pi,
    [-0.5, -0.5, 15.5, 0.5],
    4,
    0,
    [circle(x, 0, 0.5) for x in [0, 3, 10, 15]],
    "Header1x1 ignored; subsequentSR terminates/restarts previous; M00 closes final; copies at0,3,10,15",
    raw=True,
    flat=header
    + "%ADD10C,1*%D10*"
    + "".join(f"X{x * 1000000}Y0D03*" for x in [0, 3, 10, 15])
    + "M02*",
)
add(
    21,
    "aperture-number-reassignment",
    "%ADD10C,2*%D10*X0Y0D03*%ADD10C,4*%D10*X10000000Y0D03*",
    5 * math.pi,
    [-1, -2, 12, 2],
    2,
    0,
    [circle(0, 0, 1), circle(10, 0, 2)],
    "Old definition applies to first flash, replacement only to subsequent flash",
    flat=header + "%ADD10C,2*%%ADD11C,4*%D10*X0Y0D03*D11*X10000000Y0D03*M02*",
)
frame = {"min": {"x": -5, "y": -5}, "max": {"x": 5, "y": 5}}
add(
    22,
    "negative-image-explicit-frame",
    "%IPNEG*%%ADD10C,4*%D10*X0Y0D03*",
    100 - 4 * math.pi,
    [-5, -5, 5, 5],
    1,
    1,
    [rect(-5, -5, 5, 5), circle(0, 0, 2, 1)],
    "Complement of dark radius2 disc within explicitly requested 10x10 frame",
    options={"negativeImageBoundsMm": frame},
    flat=header
    + "G36*X-5000000Y-5000000D02*X5000000D01*Y5000000D01*X-5000000D01*Y-5000000D01*G37*%ADD10C,4*%D10*%LPC*%X0Y0D03*M02*",
)
add(
    23,
    "negative-image-nested-island",
    "%IPNEG*%%ADD10C,4*%%ADD11C,2*%D10*X0Y0D03*%LPC*%D11*X0Y0D03*",
    100 - 3 * math.pi,
    [-5, -5, 5, 5],
    2,
    1,
    [rect(-5, -5, 5, 5), circle(0, 0, 2, 1), circle(0, 0, 1, 2)],
    "Complement of annulus radius2/radius1: frame minus4pi pluspi",
    options={"negativeImageBoundsMm": frame},
    flat=header
    + "%ADD10C,4*%%ADD11C,2*%G36*X-5000000Y-5000000D02*X5000000D01*Y5000000D01*X-5000000D01*Y-5000000D01*G37*%LPC*%D10*X0Y0D03*%LPD*%D11*X0Y0D03*M02*",
)
std = {
    "units": "mm",
    "format": {
        "zeroSuppression": "leading",
        "notation": "absolute",
        "x": [2, 3],
        "y": [2, 3],
    },
    "apertures": {"10": {"template": "C", "modifiers": [2]}},
}
add(
    24,
    "standard-gerber-explicit-wheel",
    "G71*G90*G54D10*X1000Y2000D03*M00*",
    math.pi,
    [0, 1, 2, 3],
    1,
    0,
    [circle(1, 2, 1)],
    "Configured2.3 format decodes1000/2000 to1/2 mm; external wheel diameter2",
    options={"standardGerber": std},
    raw=True,
    flat=header + "%ADD10C,2*%D10*X1000000Y2000000D03*M02*",
)
add(
    25,
    "named-historical-invalid-aliases",
    "%ICAS*%%MOMM*%%FSDAN2X36Y36*%%ADD10C,2*%G54D10*N001g001x2.0y3.0d03*m0002*",
    math.pi,
    [1, 2, 3, 4],
    1,
    0,
    [circle(2, 3, 1)],
    "Explicit decimal coordinates unambiguously2/3mm; N sequence metadata and known ICAS pseudo-marker have no geometry effect under compatibility policy",
    raw=True,
    flat=header + "%ADD10C,2*%D10*X2000000Y3000000D03*M02*",
)
add(
    26,
    "single-quadrant-zero-length-sweep",
    "%ADD10C,1*%D10*G74*X2000000Y0D02*G03X2000000Y0I2000000J0D01*",
    math.pi / 4,
    [1.5, -0.5, 2.5, 0.5],
    1,
    0,
    [circle(2, 0, 0.5)],
    "Sweep of circular aperture along a zero-length centreline is the aperture itself; primary G74 defines zero degrees, never full circle",
    flat=header + "%ADD10C,1*%D10*X2000000Y0D03*M02*",
)


# Analytical SVG and unrelated ezdxf, before any production modifications.
def contour_svg(c):
    if c["kind"] == "circle":
        x, y = c["centre"]
        r = c["radius"]
        return f"M{x + r} {y} A{r} {r} 0 1 0 {x - r} {y} A{r} {r} 0 1 0 {x + r} {y} Z"
    v = c["vertices"]
    pieces = [f"M{v[0][0]} {v[0][1]}"]
    for i, (x, y, b) in enumerate(v):
        u, w, _ = v[(i + 1) % len(v)]
        if b:
            r = math.hypot(u - x, w - y) * (1 + b * b) / (4 * abs(b))
            pieces.append(
                f"A{r} {r} 0 {int(abs(4 * math.atan(b)) > math.pi)} {int(b > 0)} {u} {w}"
            )
        else:
            pieces.append(f"L{u} {w}")
    return " ".join(pieces) + " Z"


def signed_area(v):
    area = 0
    for (x, y, b), (u, w, _) in zip(v, v[1:] + v[:1]):
        area += (x * w - u * y) / 2
        if b:
            theta = 4 * math.atan(b)
            r = math.hypot(u - x, w - y) * (1 + b * b) / (4 * abs(b))
            area += r * r * (theta - math.sin(theta)) / 2
    return area


viewer = []
for c in cases:
    stem = c["id"].lower()
    (out / f"{stem}.gbr").write_text(c["source"], encoding="utf8", newline="\n")
    x0, y0, x1, y1 = c["bounds_mm"]
    body = (
        c["custom_svg"]
        or '<path d="'
        + " ".join(contour_svg(v) for v in c["reference_contours"])
        + '"/>'
    )
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{x1 - x0}mm" height="{y1 - y0}mm" viewBox="{x0} {-y1} {x1 - x0} {y1 - y0}"><g transform="scale(1,-1)" fill="black" fill-rule="evenodd">{body}</g></svg>\n'
    (out / f"{stem}-analytical.svg").write_text(svg, encoding="utf8", newline="\n")
    if c["reference_contours"]:
        doc = ezdxf.new("R2013")
        msp = doc.modelspace()
        for v in c["reference_contours"]:
            attrs = {"layer": f"DEPTH_{v['depth']}"}
            if v["kind"] == "circle":
                msp.add_circle(v["centre"], v["radius"], dxfattribs=attrs)
            else:
                msp.add_lwpolyline(
                    v["vertices"], format="xyb", close=True, dxfattribs=attrs
                )
        doc.saveas(out / f"{stem}-analytical.dxf")
        d = ezdxf.readfile(out / f"{stem}-analytical.dxf")
        assert not d.audit().has_errors
        measured = 0
        for e in d.modelspace():
            depth = int(e.dxf.layer.split("_")[1])
            sgn = -1 if depth % 2 else 1
            measured += sgn * (
                math.pi * e.dxf.radius**2
                if e.dxftype() == "CIRCLE"
                else abs(signed_area([(v[0], v[1], v[4]) for v in e.get_points()]))
            )
        assert abs(measured - c["area_mm2"]) < 1e-8, (stem, measured, c["area_mm2"])
        p = out / f"{stem}-analytical.dxf"
        p.write_text(p.read_text(encoding="utf8"), encoding="utf8", newline="\n")
        c["ezdxf_area_mm2"] = measured
    if c["flat_source"]:
        (out / f"{stem}-flat.gbr").write_text(
            c["flat_source"], encoding="utf8", newline="\n"
        )
    for variant in ["original"] + (["flat"] if c["flat_source"] else []):
        source = out / f"{stem}{'-flat' if variant == 'flat' else ''}.gbr"
        target = out / f"{stem}-{variant}-gerbv.svg"
        r = subprocess.run(
            [
                "C:/Program Files/gerbv/bin/gerbv.exe",
                "--export=svg",
                f"--output={target}",
                "--units=mm",
                "--border=0",
                str(source),
            ],
            capture_output=True,
            text=True,
            encoding="utf8",
            timeout=30,
        )
        message = r.stdout + r.stderr
        (out / f"{stem}-{variant}-gerbv.log").write_text(
            message, encoding="utf8", newline="\n"
        )
        if target.exists():
            target.write_text(
                target.read_text(encoding="utf8"), encoding="utf8", newline="\n"
            )
        viewer.append(
            {
                "id": c["id"],
                "variant": variant,
                "exit_code": r.returncode,
                "messages": message,
                "status": "REVIEW_PENDING",
            }
        )
    facts = {
        k: v for k, v in c.items() if k not in ["source", "custom_svg", "flat_source"]
    }
    facts.update(
        review_status="draft",
        reviewer=None,
        reviewed_at=None,
        licence="Authored CC0; primary Ucamco derivations, unrelated ezdxf and gerbv references",
    )
    (out / f"{stem}.json").write_text(
        json.dumps(facts, indent=2) + "\n", encoding="utf8", newline="\n"
    )
(out / "viewer-review.json").write_text(
    json.dumps({"version": "gerbv2.13.0", "cases": viewer}, indent=2) + "\n",
    encoding="utf8",
    newline="\n",
)
print(
    "DRAFT independent legacy references:",
    len(cases),
    "(production never imported); review before approval/registration",
)

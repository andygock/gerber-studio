"""Independent CC0 selection/matching truth; imports no production packages."""

import hashlib
import json
import math
import subprocess
import sys
from pathlib import Path

import ezdxf
from ezdxf.math import Vec2, area

OUT = Path(
    "artifacts/reference-candidate/selection"
    if "--candidate" in sys.argv
    else "tests/fixtures/selection"
)
if (OUT / "review.json").exists() and json.loads((OUT / "review.json").read_text()).get(
    "status"
) == "approved":
    raise SystemExit(
        "Approved selection references are immutable; use --candidate and independent review."
    )
OUT.mkdir(parents=True, exist_ok=True)


def rotate(p, angle, offset):
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    return [c * p[0] - s * p[1] + offset[0], s * p[0] + c * p[1] + offset[1]]


def polygon(vertices, depth=0):
    return {"kind": "path", "depth": depth, "vertices": [list(v) for v in vertices]}


def circle(radius, depth=0, centre=(0, 0)):
    return {
        "kind": "circle",
        "depth": depth,
        "centre": dict(zip(("x", "y"), centre)),
        "radius": radius,
    }


rectangle = polygon(
    [(-0.6, -0.35, 0), (0.6, -0.35, 0), (0.6, 0.35, 0), (-0.6, 0.35, 0)]
)
concave = polygon(
    [
        (-0.5, -0.5, 0),
        (0.5, -0.5, 0),
        (0.5, 0, 0),
        (0, 0, 0),
        (0, 0.5, 0),
        (-0.5, 0.5, 0),
    ]
)
capsule = polygon([(-0.6, -0.3, 0), (0.6, -0.3, 1), (0.6, 0.3, 0), (-0.6, 0.3, 1)])
hexagon = polygon(
    [
        (0.5 * math.cos(i * math.pi / 3), 0.5 * math.sin(i * math.pi / 3), 0)
        for i in range(6)
    ]
)
annulus = [circle(0.6), circle(0.25, 1)]


def transformed(contours, angle, offset):
    result = []
    for item in contours:
        if item["kind"] == "circle":
            p = rotate([item["centre"]["x"], item["centre"]["y"]], angle, offset)
            result.append(circle(item["radius"], item["depth"], p))
        else:
            result.append(
                polygon(
                    [(*rotate(v, angle, offset), v[2]) for v in item["vertices"]],
                    item["depth"],
                )
            )
    return result


def gcoord(p):
    return f"X{round(p[0] * 1000000)}Y{round(p[1] * 1000000)}"


def flat_source(contours):
    radii = sorted({c["radius"] for c in contours if c["kind"] == "circle"})
    apertures = {r: 100 + i for i, r in enumerate(radii)}
    lines = ["%FSLAX36Y36*%", "%MOMM*%", "%ADD90C,0.001*%"]
    lines += [f"%ADD{apertures[r]}C,{2 * r:.12f}*%" for r in radii]
    lines += ["D90*", "G75*"]
    for contour in contours:
        lines.append("%LPC*%" if contour["depth"] % 2 else "%LPD*%")
        if contour["kind"] == "circle":
            r, centre = contour["radius"], contour["centre"]
            lines += [
                f"D{apertures[r]}*",
                gcoord([centre["x"], centre["y"]]) + "D03*",
                "D90*",
            ]
        else:
            vertices = contour["vertices"]
            lines += ["G36*", gcoord(vertices[0]) + "D02*"]
            for a, b in zip(vertices, vertices[1:] + vertices[:1]):
                if a[2]:
                    # These references use semicircles; centre is their chord midpoint.
                    lines.append(
                        f"G03{gcoord(b)}I{round((b[0] - a[0]) * 500000)}J{round((b[1] - a[1]) * 500000)}D01*"
                    )
                else:
                    lines.append("G01" + gcoord(b) + "D01*")
            lines.append("G37*")
    return "\n".join(lines + ["M02*", ""])


header = "%FSLAX36Y36*%\n%MOMM*%\n%ADD10C,1.2X0.5*%\n%ADD11R,1.2X0.7*%\n%AMCONCAVE*4,1,6,-0.5,-0.5,0.5,-0.5,0.5,0,0,0,0,0.5,-0.5,0.5,-0.5,-0.5,0*%\n%ADD12CONCAVE*%\n"
contours, groups, source = [], [], header
angles = [0, 90, 180, 270, 17, 37.5, -23]
for index, angle in enumerate(angles):
    origin = [index * 14 - 3, 5]
    group = {"angle": angle, "origin": origin, "items": []}
    for aperture, local, geometry in [
        (10, (0, 0), annulus),
        (11, (4, 0), [rectangle]),
        (12, (1, 4), [concave]),
    ]:
        at = rotate(local, angle, origin)
        group["items"].append(len(contours))
        contours.extend(transformed(geometry, angle, at))
        source += f"%LR{angle}*%D{aperture}*{gcoord(at)}D03*\n"
    groups.append(group)
# Shape/spacing distractors at independent positions cannot satisfy the asymmetric trio.
source += (
    "%LR0*%D10*X0Y25000000D03*D11*X4100000Y25000000D03*D12*X1000000Y29000000D03*M02*\n"
)
contours.extend(transformed(annulus, 0, [0, 25]))
contours.extend(transformed([rectangle], 0, [4.1, 25]))
contours.extend(transformed([concave], 0, [1, 29]))


def write_case(name, contours, groups, source):
    (OUT / f"{name}.gbr").write_text(source, newline="\n")
    (OUT / f"{name}-flat.gbr").write_text(flat_source(contours), newline="\n")
    doc = ezdxf.new("R2013")
    msp = doc.modelspace()
    total = 0
    for contour in contours:
        sign = -1 if contour["depth"] % 2 else 1
        if contour["kind"] == "circle":
            msp.add_circle(tuple(contour["centre"].values()), contour["radius"])
            total += sign * math.pi * contour["radius"] ** 2
        else:
            vertices = contour["vertices"]
            msp.add_lwpolyline(vertices, format="xyb", close=True)
            signed = area([Vec2(v[:2]) for v in vertices])
            for a, b in zip(vertices, vertices[1:] + vertices[:1]):
                if a[2]:
                    radius = math.dist(a[:2], b[:2]) / 2
                    signed += math.pi * radius**2 / 2
            total += sign * signed
    doc.saveas(OUT / f"{name}-analytical.dxf")
    dxf_path = OUT / f"{name}-analytical.dxf"
    dxf_path.write_text(dxf_path.read_text(), newline="\n")
    assert not ezdxf.readfile(OUT / f"{name}-analytical.dxf").audit().has_errors
    facts = {
        "id": name.upper(),
        "contours": contours,
        "groups": groups,
        "area_mm2": total,
        "construction": "Independent rigid transforms of circles, polygon shoelace area and semicircle sectors; unrelated ezdxf entity construction/audit",
    }
    (OUT / f"{name}.json").write_text(json.dumps(facts, indent=2) + "\n", newline="\n")
    result = subprocess.run(
        [
            "C:/Program Files/gerbv/bin/gerbv.exe",
            "--export=png",
            f"--output={OUT / name}-gerbv.png",
            "--dpi=254",
            "--border=5",
            "--background=#000000",
            "--foreground=#ffffffff",
            "--antialias",
            str(OUT / f"{name}-flat.gbr"),
        ],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr
    (OUT / f"{name}-gerbv.log").write_text(result.stdout + result.stderr, newline="\n")


write_case("f045", contours, groups, source)
# Geometry bank compares arbitrary contours independent of aperture construction.
contours, groups = [], []
for row, geometry in enumerate(
    [
        [circle(0.45)],
        [rectangle],
        [capsule],
        [hexagon],
        [concave],
        annulus,
        [circle(0.3, centre=(-0.6, 0)), circle(0.3, centre=(0.6, 0))],
    ]
):
    pair = []
    for angle, origin in [(0, [0, row * 8]), (37.5, [20, row * 8])]:
        start = len(contours)
        contours.extend(transformed(geometry, angle, origin))
        contours.extend(
            transformed([circle(0.15)], angle, rotate([3, 2], angle, origin))
        )
        pair.append(
            {"angle": angle, "origin": origin, "start": start, "end": len(contours)}
        )
    groups.append(pair)
write_case("f046", contours, groups, flat_source(contours))
review = {
    "status": "draft",
    "reviewer": None,
    "date": "2026-10-11",
    "licence": "Authored CC0",
    "evidence": "Independent analytical contour transforms, ezdxf 1.4.3 audit and gerbv 2.13.0 flat-source rendering. Review before approval.",
    "files": {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(OUT.iterdir())
        if p.name != "review.json"
    },
}
(OUT / "review.json").write_text(json.dumps(review, indent=2) + "\n", newline="\n")
print(
    "F045/F046 independent analytical, DXF and gerbv references generated; review pending"
)

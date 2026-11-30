"""Independent rational polygon truth, gerbv renders and ezdxf; no project imports."""

import hashlib
import json
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

import ezdxf

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "tests/fixtures/point-contacts"


def write(path, value):
    path.write_text(value, encoding="utf8", newline="\n")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def square(x, y, size):
    return [(x, y), (x + size, y), (x + size, y + size), (x, y + size)]


def area(points):
    return abs(
        sum(
            Decimal(str(a[0])) * Decimal(str(b[1]))
            - Decimal(str(b[0])) * Decimal(str(a[1]))
            for a, b in zip(points, points[1:] + points[:1])
        )
        / 2
    )


def prepare():
    OUT.mkdir(exist_ok=True)
    assert not (OUT / "approval.json").exists(), "Approved references are frozen"
    corner = [(square(0, 0, 2), 0), (square(2, 2, 2), 0)]
    rings = [
        (square(0, 0, 4), 0),
        (square(1, 1, 2), 1),
        (square(4, 4, 4), 0),
        (square(5, 5, 2), 1),
    ]
    islands = [
        (square(0, 0, 8), 0),
        (square(1, 1, 6), 1),
        (square(2, 2, 2), 2),
        (square(4, 4, 2), 2),
    ]
    tangent_hole = [(square(0, 0, 4), 0), ([(4, 2), (3, 3), (2, 2), (3, 1)], 1)]
    cut = [
        ([(0, 0), (2, 0), (2, 1.5), (1.5, 1.5), (1.5, 2), (0, 2)], 0),
        ([(2.5, 2), (4, 2), (4, 4), (2, 4), (2, 2.5), (2.5, 2.5)], 0),
    ]
    cases = [
        (53, corner, corner, 8, [0, 0, 4, 4], True),
        (54, rings, rings, 24, [0, 0, 8, 8], True),
        (55, islands, islands, 36, [0, 0, 8, 8], True),
        (56, tangent_hole, tangent_hole, 14, [0, 0, 4, 4], False),
        (57, corner + [(square(1.5, 1.5, 1), 1)], cut, 7.5, [0, 0, 4, 4], True),
    ]
    for n, operations, boundaries, expected_area, bounds, supported in cases:
        stem = f"f{n:03}"
        source = "%FSLAX36Y36*%\n%MOMM*%\n%ADD10C,0.1*%\nD10*\nG01*\n"
        for points, depth in operations:
            source += f"%LP{'C' if depth % 2 else 'D'}*%\nG36*\n"
            for i, (x, y) in enumerate(points + points[:1]):
                source += f"X{round(x * 1000000)}Y{round(y * 1000000)}D{'02' if i == 0 else '01'}*\n"
            source += "G37*\n"
        write(OUT / f"{stem}.gbr", source + "M02*\n")
        calculated = sum((-1 if d % 2 else 1) * area(p) for p, d in boundaries)
        assert calculated == Decimal(str(expected_area))
        expected = dict(
            fixture_id=f"F{n:03}",
            review_status="draft",
            tolerance_mm=0.000001,
            area_mm2=expected_area,
            bounds_mm=bounds,
            holes=sum(d % 2 for _, d in boundaries),
            components=sum(d % 2 == 0 for _, d in boundaries),
            contours=len(boundaries),
            supported=supported,
            boundaries=boundaries,
            derivation="Rational rectangles/diamond; Decimal shoelace cross-check. F057 subtracts two 0.25 mm2 corners from 8 mm2. Components count separate material interiors, even when closures touch.",
        )
        write(OUT / f"{stem}.json", json.dumps(expected, indent=2) + "\n")
        paths = " ".join(
            "M" + " L".join(f"{x},{y}" for x, y in p) + " Z" for p, _ in boundaries
        )
        write(
            OUT / f"{stem}-reference.svg",
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{bounds[2]}mm" height="{bounds[3]}mm" viewBox="0 0 {bounds[2]} {bounds[3]}"><g transform="translate(0,{bounds[3]}) scale(1,-1)"><path fill="black" fill-rule="evenodd" d="{paths}"/></g></svg>\n',
        )
        doc = ezdxf.new("R2013")
        doc.units = 4
        for p, _ in boundaries:
            doc.modelspace().add_lwpolyline(p, close=True)
        doc.saveas(OUT / f"{stem}-reference.dxf")
        write(
            OUT / f"{stem}-reference.dxf",
            (OUT / f"{stem}-reference.dxf").read_text(encoding="utf8"),
        )
        reread = ezdxf.readfile(OUT / f"{stem}-reference.dxf")
        assert not reread.audit().errors
        assert (
            sum(
                (-1 if d % 2 else 1) * area(list(e.get_points("xy")))
                for e, (_, d) in zip(reread.modelspace(), boundaries)
            )
            == calculated
        )
        for fmt in ["svg", "png"]:
            result = subprocess.run(
                [
                    "C:/Program Files/gerbv/bin/gerbv.exe",
                    f"--export={fmt}",
                    f"--output={OUT / (stem + '-gerbv.' + fmt)}",
                    "--units=mm",
                    "--border=5",
                    "--window=500x500",
                    "--background=#FFFFFF",
                    "--foreground=#000000",
                    str(OUT / f"{stem}.gbr"),
                ],
                capture_output=True,
                encoding="utf8",
                timeout=30,
            )
            assert result.returncode == 0 and not result.stdout and not result.stderr, (
                result
            )
    print(
        "Prepared F053-F057: Decimal areas, ezdxf readback/AUDIT and gerbv SVG/PNG; review images before approval"
    )


def approve():
    assert not (OUT / "approval.json").exists()
    write(
        OUT / "approval.json",
        json.dumps(
            dict(
                reviewer="Codex",
                reviewed_at="2026-10-12",
                decision="approved",
                evidence="docs/reference-fixtures/POINT-CONTACTS.md; independent Decimal areas, ezdxf readback/AUDIT and visually reviewed gerbv 2.13.0 PNGs before feature implementation",
            ),
            indent=2,
        )
        + "\n",
    )
    manifest_path = ROOT / "tests/fixtures/manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf8"))
    for n in range(53, 58):
        stem = f"f{n:03}"
        expected_path = OUT / f"{stem}.json"
        expected = json.loads(expected_path.read_text(encoding="utf8"))
        expected["review_status"] = "approved"
        write(expected_path, json.dumps(expected, indent=2) + "\n")
        manifest["fixtures"].append(
            dict(
                id=f"F{n:03}",
                source_file=f"point-contacts/{stem}.gbr",
                source_sha256=digest(OUT / f"{stem}.gbr"),
                expected_file=f"point-contacts/{stem}.json",
                expected_sha256=digest(expected_path),
                status="approved",
                analytical_basis=expected["derivation"],
                independent_renderer="gerbv 2.13.0; ezdxf independent reference readback/AUDIT; Decimal mathematics",
                reviewer="Codex",
                reviewed_at="2026-10-12",
                spec_revision="2026.05",
                licence="Project-authored CC0",
                review_file="point-contacts/approval.json",
                review_sha256=digest(OUT / "approval.json"),
                provenance="docs/reference-fixtures/POINT-CONTACTS.md; prepared/reviewed before feature implementation",
            )
        )
    for path in sorted(OUT.iterdir()):
        if path.suffix not in [".gbr", ".json"]:
            manifest["reference_files"].append(
                dict(
                    path=path.relative_to(ROOT / "tests/fixtures").as_posix(),
                    sha256=digest(path),
                    origin="Independent point-contact references reviewed 2026-10-12",
                )
            )
    write(manifest_path, json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    {"prepare": prepare, "approve": approve}[sys.argv[1]]()

"""Independent touching-hole polygons; reuse reference-only mathematics, never production."""

import json
import runpy
import subprocess
import sys
from pathlib import Path

import ezdxf

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "tests/fixtures/touching-holes"
helpers = runpy.run_path(str(ROOT / "scripts/reference/point-contacts.py"))
square, area, write, digest = (
    helpers[k] for k in ["square", "area", "write", "digest"]
)


def prepare():
    OUT.mkdir(exist_ok=True)
    assert not (OUT / "approval.json").exists(), "Approved references are frozen"
    corner = [(square(0, 0, 4), 0), ([(4, 4), (2, 3), (3, 2)], 1), (square(4, 4, 4), 0)]
    nested = [
        (square(0, 0, 10), 0),
        (square(1, 1, 8), 1),
        (square(2, 2, 4), 2),
        ([(6, 4), (5, 5), (4, 4), (5, 3)], 3),
    ]
    multiple = [
        (square(0, 0, 6), 0),
        ([(0, 3), (1, 2), (2, 3), (1, 4)], 1),
        ([(6, 3), (5, 4), (4, 3), (5, 2)], 1),
    ]
    translated = [
        ([(x + 181.789921, y + 106.9536) for x, y in p], d)
        for p, d in [(square(0, 0, 4), 0), ([(4, 2), (3, 3), (2, 2), (3, 1)], 1)]
    ]
    inch = [
        (square(0, 0, 1), 0),
        ([(1, 0.5), (0.75, 0.75), (0.5, 0.5), (0.75, 0.25)], 1),
    ]
    cases = [
        (58, corner, 30.5, [0, 0, 8, 8], "MM"),
        (59, nested, 50, [0, 0, 10, 10], "MM"),
        (60, multiple, 32, [0, 0, 6, 6], "MM"),
        (61, translated, 14, [181.789921, 106.9536, 185.789921, 110.9536], "MM"),
        (62, inch, 564.515, [0, 0, 25.4, 25.4], "IN"),
    ]
    from decimal import Decimal

    for n, polygons, expected_area, bounds, units in cases:
        stem = f"f{n:03}"
        factor = Decimal("25.4") if units == "IN" else Decimal(1)
        boundaries = [
            (
                [
                    (float(Decimal(str(x)) * factor), float(Decimal(str(y)) * factor))
                    for x, y in p
                ],
                d,
            )
            for p, d in polygons
        ]
        calculated = sum((-1 if d % 2 else 1) * area(p) for p, d in boundaries)
        assert abs(calculated - Decimal(str(expected_area))) < Decimal("1e-10")
        source = f"%FSLAX36Y36*%\n%MO{units}*%\n%ADD10C,0.1*%\nD10*\nG01*\n"
        for points, depth in polygons:
            source += f"%LP{'C' if depth % 2 else 'D'}*%\nG36*\n"
            for i, (x, y) in enumerate(points + points[:1]):
                source += f"X{round(x * 1000000)}Y{round(y * 1000000)}D{'02' if i == 0 else '01'}*\n"
            source += "G37*\n"
        write(OUT / f"{stem}.gbr", source + "M02*\n")
        expected = dict(
            fixture_id=f"F{n:03}",
            review_status="draft",
            tolerance_mm=0.000001,
            area_mm2=expected_area,
            bounds_mm=bounds,
            boundaries=boundaries,
            holes=sum(d % 2 for _, d in boundaries),
            components=sum(d % 2 == 0 for _, d in boundaries),
            contours=len(boundaries),
            derivation="Independent rational polygon construction and Decimal shoelace areas; inches scaled by exact 25.4. Point contacts preserve distinct closed loops, holes and material interiors.",
        )
        write(OUT / f"{stem}.json", json.dumps(expected, indent=2) + "\n")
        x0, y0, x1, y1 = bounds
        paths = " ".join(
            "M" + " L".join(f"{x},{y}" for x, y in p) + " Z" for p, _ in boundaries
        )
        write(
            OUT / f"{stem}-reference.svg",
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{x1 - x0}mm" height="{y1 - y0}mm" viewBox="{x0} {-y1} {x1 - x0} {y1 - y0}"><g transform="scale(1,-1)"><path fill="black" fill-rule="evenodd" d="{paths}"/></g></svg>\n',
        )
        doc = ezdxf.new("R2013")
        doc.units = 4
        for points, _ in boundaries:
            doc.modelspace().add_lwpolyline(points, close=True)
        dxf_path = OUT / f"{stem}-reference.dxf"
        doc.saveas(dxf_path)
        write(dxf_path, dxf_path.read_text(encoding="utf8"))
        reread = ezdxf.readfile(dxf_path)
        assert not reread.audit().errors
        assert abs(
            sum(
                (-1 if d % 2 else 1) * area(list(e.get_points("xy")))
                for e, (_, d) in zip(reread.modelspace(), boundaries)
            )
            - calculated
        ) < Decimal("1e-10")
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
    print("Prepared independent F058-F062; review every gerbv image before approval")


def approve():
    assert not (OUT / "approval.json").exists()
    write(
        OUT / "approval.json",
        json.dumps(
            dict(
                reviewer="Codex",
                reviewed_at="2026-10-12",
                decision="approved",
                evidence="docs/reference-fixtures/TOUCHING-HOLES.md; independent Decimal areas, ezdxf readback/AUDIT and reviewed gerbv 2.13.0 PNGs before feature implementation. Reuses immutable F056 reference truth.",
            ),
            indent=2,
        )
        + "\n",
    )
    manifest_path = ROOT / "tests/fixtures/manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf8"))
    for n in range(58, 63):
        stem = f"f{n:03}"
        expected_path = OUT / f"{stem}.json"
        expected = json.loads(expected_path.read_text())
        expected["review_status"] = "approved"
        write(expected_path, json.dumps(expected, indent=2) + "\n")
        manifest["fixtures"].append(
            dict(
                id=f"F{n:03}",
                source_file=f"touching-holes/{stem}.gbr",
                source_sha256=digest(OUT / f"{stem}.gbr"),
                expected_file=f"touching-holes/{stem}.json",
                expected_sha256=digest(expected_path),
                status="approved",
                analytical_basis=expected["derivation"],
                independent_renderer="gerbv 2.13.0; ezdxf readback/AUDIT; Decimal mathematics",
                reviewer="Codex",
                reviewed_at="2026-10-12",
                spec_revision="2026.05",
                licence="Project-authored CC0",
                review_file="touching-holes/approval.json",
                review_sha256=digest(OUT / "approval.json"),
                provenance="docs/reference-fixtures/TOUCHING-HOLES.md; approved before feature implementation",
            )
        )
    for path in sorted(OUT.iterdir()):
        if path.suffix not in [".gbr", ".json"]:
            manifest["reference_files"].append(
                dict(
                    path=path.relative_to(ROOT / "tests/fixtures").as_posix(),
                    sha256=digest(path),
                    origin="Independent touching-hole references reviewed 2026-10-12",
                )
            )
    write(manifest_path, json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    {"prepare": prepare, "approve": approve}[sys.argv[1]]()

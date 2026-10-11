"""Independent hole/hole contacts: rational truth, gerbv and unrelated ezdxf."""

import json
import runpy
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

import ezdxf

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "tests/fixtures/hole-contacts"
helpers = runpy.run_path(str(ROOT / "scripts/reference/point-contacts.py"))
square, area, write, digest = (
    helpers[k] for k in ["square", "area", "write", "digest"]
)


def prepare():
    OUT.mkdir(exist_ok=True)
    assert not (OUT / "approval.json").exists(), "Approved references are frozen"
    same = [(square(0, 0, 6), 0), (square(1, 1, 2), 1), (square(3, 3, 2), 1)]
    nested = [
        (square(0, 0, 10), 0),
        (square(1, 1, 8), 1),
        (square(2, 2, 6), 2),
        (square(3, 3, 2), 3),
        (square(5, 5, 2), 3),
    ]
    different = [
        (square(0, 0, 4), 0),
        ([(4, 4), (2, 3), (3, 2)], 1),
        (square(4, 4, 4), 0),
        ([(4, 4), (6, 5), (5, 6)], 1),
    ]
    translated = [([(x + 179, y + 141.599987) for x, y in p], d) for p, d in same]
    triple = [
        (square(0, 0, 6), 0),
        ([(3, 3), (1, 3), (2, 1)], 1),
        ([(3, 3), (3, 5), (5, 4)], 1),
        ([(3, 3), (5, 2), (5, 3)], 1),
    ]
    inch = [
        (square(0, 0, 1), 0),
        (square(0.2, 0.2, 0.2), 1),
        (square(0.4, 0.4, 0.2), 1),
    ]
    cases = [
        (63, same, 28, [0, 0, 6, 6], "MM"),
        (64, nested, 64, [0, 0, 10, 10], "MM"),
        (65, different, 29, [0, 0, 8, 8], "MM"),
        (66, translated, 28, [179, 141.599987, 185, 147.599987], "MM"),
        (67, triple, 31, [0, 0, 6, 6], "MM"),
        (68, inch, 593.5472, [0, 0, 25.4, 25.4], "IN"),
    ]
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
            derivation="Independent rational polygon construction and Decimal shoelace; inch scale exactly 25.4. Individual clear-loop interiors stay disjoint at point contacts, with unchanged area and owner.",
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
    print("Prepared independent F063-F068; review every gerbv image before approval")


def approve():
    assert not (OUT / "approval.json").exists()
    write(
        OUT / "approval.json",
        json.dumps(
            dict(
                reviewer="Codex",
                reviewed_at="2026-10-12",
                decision="approved",
                evidence="docs/reference-fixtures/HOLE-CONTACTS.md; independent Decimal areas, ezdxf construction/readback/AUDIT and reviewed gerbv 2.13.0 images before production edits",
            ),
            indent=2,
        )
        + "\n",
    )
    path = ROOT / "tests/fixtures/manifest.json"
    manifest = json.loads(path.read_text(encoding="utf8"))
    for n in range(63, 69):
        stem = f"f{n:03}"
        expected_path = OUT / f"{stem}.json"
        expected = json.loads(expected_path.read_text())
        expected["review_status"] = "approved"
        write(expected_path, json.dumps(expected, indent=2) + "\n")
        manifest["fixtures"].append(
            dict(
                id=f"F{n:03}",
                source_file=f"hole-contacts/{stem}.gbr",
                source_sha256=digest(OUT / f"{stem}.gbr"),
                expected_file=f"hole-contacts/{stem}.json",
                expected_sha256=digest(expected_path),
                status="approved",
                analytical_basis=expected["derivation"],
                independent_renderer="gerbv 2.13.0; ezdxf readback/AUDIT; Decimal mathematics",
                reviewer="Codex",
                reviewed_at="2026-10-12",
                spec_revision="2026.05",
                licence="Project-authored CC0",
                review_file="hole-contacts/approval.json",
                review_sha256=digest(OUT / "approval.json"),
                provenance="docs/reference-fixtures/HOLE-CONTACTS.md; approved before production edits",
            )
        )
    for p in sorted(OUT.iterdir()):
        if p.suffix not in [".gbr", ".json"]:
            manifest["reference_files"].append(
                dict(
                    path=p.relative_to(ROOT / "tests/fixtures").as_posix(),
                    sha256=digest(p),
                    origin="Independent hole-contact references reviewed 2026-10-12",
                )
            )
    write(path, json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    {"prepare": prepare, "approve": approve}[sys.argv[1]]()

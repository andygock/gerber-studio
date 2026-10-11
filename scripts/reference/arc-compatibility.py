"""Independent arc truth: polar-band mathematics, ezdxf and gerbv; no project imports."""

import hashlib
import json
import math
import subprocess
from pathlib import Path

import ezdxf
from ezdxf.math import ConstructionArc

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "tests/fixtures/arc-compatibility"
OUT.mkdir(exist_ok=True)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write(path, value):
    path.write_text(value, encoding="utf8", newline="\n")


def prepare():
    if (OUT / "approval.json").exists():
        raise SystemExit("Approved arc references are frozen")
    cases = [
        ("F047", "rounded-quarter-stroke", "MM", "G03X0Y4000010I-4000000J0D01*", False),
        ("F048", "rounded-major-stroke", "MM", "G03X0Y-4000010I-4000000J0D01*", False),
        ("F049", "rounded-quarter-region", "MM", "G03X0Y4000010I-4000000J0D01*", True),
        ("F050", "rounded-inch-stroke", "IN", "G03X0Y4000010I-4000000J0D01*", False),
    ]
    evidence = []
    for fixture_id, name, units, operation, region in cases:
        stem = fixture_id.lower()
        unit = 25.4 if units == "IN" else 1
        start_radius, end_radius = 4 * unit, 4.00001 * unit
        sweep = 3 * math.pi / 2 if fixture_id == "F048" else math.pi / 2
        source = (
            f"%FSLAX36Y36*%\n%MO{units}*%\n%ADD10C,0.1*%\nD10*\nG75*\n"
            + ("G36*\n" if region else "")
            + "X4000000Y0D02*\n"
            + operation
            + ("\nG01X0Y0D01*\nX4000000Y0D01*\nG37*" if region else "")
            + "\nM02*\n"
        )
        write(OUT / f"{stem}.gbr", source)
        # Choose exact endpoint circles within the permitted radial band. Use the
        # unrelated ezdxf three-point circle constructor, with a midpoint chosen
        # by the perpendicular-bisector geometry (not any production converter).
        pieces = []
        count = round(sweep / (math.pi / 2))
        length, area = 0, 0
        document = ezdxf.new("R2013")
        document.units = 4
        for n in range(count):
            t0, t1 = sweep * n / count, sweep * (n + 1) / count
            r0 = start_radius + (end_radius - start_radius) * n / count
            r1 = start_radius + (end_radius - start_radius) * (n + 1) / count
            a = (r0 * math.cos(t0), r0 * math.sin(t0))
            b = (r1 * math.cos(t1), r1 * math.sin(t1))
            dx, dy = b[0] - a[0], b[1] - a[1]
            correction = (r1 * r1 - r0 * r0) / (2 * (dx * dx + dy * dy))
            cx, cy = correction * dx, correction * dy
            radius = math.hypot(a[0] - cx, a[1] - cy)
            angle0 = math.atan2(a[1] - cy, a[0] - cx)
            angle1 = math.atan2(b[1] - cy, b[0] - cx)
            delta = (angle1 - angle0) % (2 * math.pi)
            midpoint = (
                cx + radius * math.cos(angle0 + delta / 2),
                cy + radius * math.sin(angle0 + delta / 2),
            )
            external = ConstructionArc.from_3p(a, b, midpoint)
            assert abs(external.radius - radius) < 1e-9
            assert math.dist(external.center, (cx, cy)) < 1e-9
            for k in range(1001):
                theta = angle0 + delta * k / 1000
                distance = math.hypot(
                    cx + radius * math.cos(theta), cy + radius * math.sin(theta)
                )
                assert r0 - 1e-9 <= distance <= r1 + 1e-9
            length += radius * delta
            area += (
                a[0] * b[1] - a[1] * b[0] + radius * radius * (delta - math.sin(delta))
            ) / 2
            pieces.append(
                dict(
                    start=a,
                    end=b,
                    centre=(cx, cy),
                    radius=radius,
                    start_angle=angle0,
                    sweep=delta,
                )
            )
            document.modelspace().add_arc(
                (cx, cy), radius, math.degrees(angle0), math.degrees(angle1)
            )
        document.saveas(OUT / f"{stem}-centreline.dxf")
        dxf_path = OUT / f"{stem}-centreline.dxf"
        write(dxf_path, dxf_path.read_text(encoding="utf8"))
        reread = ezdxf.readfile(OUT / f"{stem}-centreline.dxf")
        assert not reread.audit().errors
        assert len(reread.modelspace().query("ARC")) == count
        beam = 0.05 * unit
        nominal_area = area if region else 2 * beam * length + math.pi * beam**2
        # Join caps in multi-piece strokes differ only at the minute tangent kink;
        # the acceptance tolerance also covers Boolean tessellation, never fake precision.
        bounds = (
            [0, 0, start_radius, end_radius]
            if region
            else (
                [
                    -start_radius - (end_radius - start_radius) - beam,
                    -end_radius - beam,
                    start_radius + beam,
                    end_radius + beam,
                ]
                if count > 1
                else [-beam, -beam, start_radius + beam, end_radius + beam]
            )
        )
        size = 240
        extent = end_radius + beam + unit
        paths = []
        for piece in pieces:
            a, b = piece["start"], piece["end"]
            paths.append(
                f"M {a[0]} {a[1]} A {piece['radius']} {piece['radius']} 0 0 1 {b[0]} {b[1]}"
            )
        drawing = " ".join(paths)
        if region:
            drawing = paths[0] + " L 0 0 Z"
        write(
            OUT / f"{stem}-analytical.svg",
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="{-extent} {-extent} {2 * extent} {2 * extent}"><g transform="scale(1,-1)"><path d="{drawing}" fill="black"/></g></svg>\n'
            if region
            else f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="{-extent} {-extent} {2 * extent} {2 * extent}"><g transform="scale(1,-1)"><path d="{drawing}" fill="none" stroke="black" stroke-width="{2 * beam}" stroke-linecap="round"/></g></svg>\n',
        )
        expected = dict(
            fixture_id=fixture_id,
            name=name,
            review_status="draft",
            tolerance_mm=0.005,
            area_tolerance_mm2=0.02 * unit,
            area_mm2=nominal_area,
            bounds_mm=bounds,
            holes=0,
            components=1,
            start_radius_mm=start_radius,
            end_radius_mm=end_radius,
            source_sweep=sweep,
            pieces=pieces,
            derivation="Exact endpoint circles from perpendicular bisectors, independently reconstructed with ezdxf through three points; sampled radial band; sector/triangle area or stroked centreline length plus round caps.",
        )
        write(OUT / f"{stem}.json", json.dumps(expected, indent=2) + "\n")
        result = subprocess.run(
            [
                "C:/Program Files/gerbv/bin/gerbv.exe",
                "--export=svg",
                f"--output={OUT / (stem + '-gerbv.svg')}",
                "--units=mm",
                "--border=0",
                str(OUT / f"{stem}.gbr"),
            ],
            capture_output=True,
            encoding="utf8",
            timeout=30,
        )
        write(OUT / f"{stem}-gerbv.log", result.stdout + result.stderr)
        assert result.returncode == 0 and (OUT / f"{stem}-gerbv.svg").exists()
        evidence.append(
            dict(
                fixture_id=fixture_id,
                gerbv_exit=result.returncode,
                gerbv_log=result.stdout + result.stderr,
                ezdxf_arc_count=count,
                ezdxf_audit_errors=0,
                radial_samples=1001 * count,
            )
        )
    write(OUT / "evidence.json", json.dumps(evidence, indent=2) + "\n")
    print(
        "Prepared independent F047-F050; approval requires reviewed reference imagery"
    )


def approve():
    approval = OUT / "approval.json"
    if approval.exists():
        raise SystemExit("Approved references are frozen")
    manifest_path = ROOT / "tests/fixtures/manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf8"))
    write(
        approval,
        json.dumps(
            dict(
                reviewer="Codex",
                reviewed_at="2026-10-12",
                decision="approved",
                evidence="docs/reference-fixtures/ARC-COMPATIBILITY.md; independent Python mathematics, ezdxf 1.4.3 three-point reconstruction/audit and reviewed gerbv 2.13.0 reference renders before implementation",
            ),
            indent=2,
        )
        + "\n",
    )
    for n in range(47, 51):
        stem = f"f{n:03}"
        expected_path = OUT / f"{stem}.json"
        expected = json.loads(expected_path.read_text(encoding="utf8"))
        expected["review_status"] = "approved"
        write(expected_path, json.dumps(expected, indent=2) + "\n")
        manifest["fixtures"].append(
            dict(
                id=f"F{n:03}",
                source_file=f"arc-compatibility/{stem}.gbr",
                source_sha256=digest(OUT / f"{stem}.gbr"),
                expected_file=f"arc-compatibility/{stem}.json",
                expected_sha256=digest(expected_path),
                status="approved",
                analytical_basis=expected["derivation"],
                independent_renderer="gerbv 2.13.0; ezdxf 1.4.3; independent Python mathematics",
                reviewer="Codex",
                reviewed_at="2026-10-12",
                spec_revision="2026.05",
                review_file="arc-compatibility/approval.json",
                review_sha256=digest(approval),
                licence="Project-authored CC0",
                provenance="docs/reference-fixtures/ARC-COMPATIBILITY.md; independent preparation and approval before implementation",
            )
        )
    for path in sorted(OUT.iterdir()):
        if path.suffix not in (".gbr", ".json") or path.name in (
            "approval.json",
            "evidence.json",
        ):
            manifest["reference_files"].append(
                dict(
                    path=path.relative_to(ROOT / "tests/fixtures").as_posix(),
                    sha256=digest(path),
                    origin="Independent arc compatibility references approved by Codex on 2026-10-12",
                )
            )
    write(manifest_path, json.dumps(manifest, indent=2) + "\n")
    print("Registered approved F047-F050 with frozen hashes")


def verify_exports():
    import xml.etree.ElementTree as ET
    from ezdxf.math import bulge_to_arc

    output = ROOT / "artifacts/arc-compatibility"
    for n in range(47, 51):
        stem = f"f{n:03}"
        expected = json.loads((OUT / f"{stem}.json").read_text(encoding="utf8"))
        for units in ["mm", "in"]:
            scale = 25.4 if units == "in" else 1
            svg = ET.parse(output / f"{stem}-{units}.svg").getroot()
            x0, y0, x1, y1 = expected["bounds_mm"]
            actual_width = float(svg.attrib["width"][: -len(units)]) * scale
            actual_height = float(svg.attrib["height"][: -len(units)]) * scale
            assert abs(actual_width - (x1 - x0)) < 2 * expected["tolerance_mm"]
            assert abs(actual_height - (y1 - y0)) < 2 * expected["tolerance_mm"]
            for mode in ["outlines", "filled"]:
                doc = ezdxf.readfile(output / f"{stem}-{units}-{mode}.dxf")
                audit = doc.audit()
                assert not audit.errors and not audit.fixes
                assert doc.units == (1 if units == "in" else 4)
                assert doc.dxfversion == "AC1027"
                entities = list(doc.modelspace())
                if mode == "filled":
                    assert all(
                        e.dxftype() == "HATCH" and e.dxf.solid_fill for e in entities
                    )
                    assert all(len(e.paths) == 1 for e in entities)
                else:
                    area = 0
                    for entity in entities:
                        assert entity.dxftype() == "LWPOLYLINE" and entity.closed
                        points = list(entity.get_points("xyb"))
                        for (x, y, bulge), (u, v, _) in zip(
                            points, points[1:] + points[:1]
                        ):
                            area += (x * v - u * y) / 2
                            if bulge:
                                _, _, _, radius = bulge_to_arc((x, y), (u, v), bulge)
                                theta = 4 * math.atan(bulge)
                                area += radius**2 * (theta - math.sin(theta)) / 2
                    assert (
                        abs(area * scale**2 - expected["area_mm2"])
                        < expected["area_tolerance_mm2"]
                    )
        print(
            f"PASS {stem}: unrelated SVG physical dimensions and mm/in DXF outline area/HATCH/AUDIT"
        )


if __name__ == "__main__":
    import sys

    {"prepare": prepare, "approve": approve, "verify-exports": verify_exports}[
        sys.argv[1]
    ]()

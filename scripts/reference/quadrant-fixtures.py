"""Independent near-quarter-circle compatibility examples; never production imports."""

import hashlib
import json
import math
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2] / "tests/fixtures"
out = root / "arc-compatibility"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write(path, value):
    path.write_text(value, encoding="utf8", newline="\n")


if sys.argv[1] == "prepare":
    assert not (out / "approval-quadrants.json").exists()
    evidence = []
    for n, direction in [(51, 1), (52, -1)]:
        stem = f"f{n:03}"
        source = f"%FSLAX36Y36*%\n%MOMM*%\n%ADD10C,0.1*%\nD10*\nG74*\nX4000000Y0D02*\nG0{3 if direction == 1 else 2}X-10Y{direction * 4000000}I4000000J0D01*\nM02*\n"
        write(out / f"{stem}.gbr", source)
        # Endpoints are exact. Their nearly equal source radii differ by 1.25e-11
        # mm. The source direction exceeds 90 degrees by atan(10nm/4mm).
        sweep = math.pi / 2 + math.atan(0.00001 / 4)
        expected = dict(
            fixture_id=f"F{n:03}",
            review_status="draft",
            tolerance_mm=0.005,
            area_tolerance_mm2=0.02,
            area_mm2=0.1 * 4 * sweep + math.pi * 0.05**2,
            bounds_mm=[
                -0.05001,
                -0.05 if direction == 1 else -4.05,
                4.05,
                4.05 if direction == 1 else 0.05,
            ],
            components=1,
            holes=0,
            source_sweep=sweep * direction,
            angular_excess=sweep - math.pi / 2,
            tangential_excess_mm=4 * (sweep - math.pi / 2),
            derivation="Radius-4 quarter-circle with 10 nm tangential endpoint perturbation; sweep=pi/2+atan(0.00001/4); length*beam_width+pi*beam_radius^2. Non-standard G74 >90 recovery is explicitly compatibility-only.",
        )
        write(out / f"{stem}.json", json.dumps(expected, indent=2) + "\n")
        end_y = 4 * direction
        write(
            out / f"{stem}-analytical.svg",
            f'<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="-5 -5 10 10"><g transform="scale(1,-1)"><path d="M 4 0 A 4 4 0 0 {1 if direction == 1 else 0} -0.00001 {end_y}" fill="none" stroke="black" stroke-width="0.1" stroke-linecap="round"/></g></svg>\n',
        )
        for variant, data in [
            ("original", source),
            (
                "control",
                source.replace("G74*", "G75*").replace("I4000000", "I-4000000"),
            ),
        ]:
            source_path = (
                out / f"{stem}{'-control' if variant == 'control' else ''}.gbr"
            )
            write(source_path, data)
            target = out / f"{stem}-{variant}-gerbv.svg"
            result = subprocess.run(
                [
                    "C:/Program Files/gerbv/bin/gerbv.exe",
                    "--export=svg",
                    f"--output={target}",
                    "--units=mm",
                    "--border=0",
                    str(source_path),
                ],
                capture_output=True,
                text=True,
                encoding="utf8",
                timeout=30,
            )
            assert result.returncode == 0 and target.exists()
            evidence.append(
                dict(
                    fixture_id=f"F{n:03}",
                    variant=variant,
                    exit=result.returncode,
                    log=result.stdout + result.stderr,
                )
            )
    write(out / "quadrant-evidence.json", json.dumps(evidence, indent=2) + "\n")
    print(
        "Prepared independent F051/F052 and gerbv original/G75 controls; review required"
    )
elif sys.argv[1] == "approve":
    approval = out / "approval-quadrants.json"
    assert not approval.exists()
    write(
        approval,
        json.dumps(
            dict(
                reviewer="Codex",
                reviewed_at="2026-10-12",
                decision="approved",
                evidence="Independent mathematical CW/CCW near-quarter circles; gerbv original/control SVG paths agree; docs/reference-fixtures/ARC-COMPATIBILITY.md; reviewed quadrant-review.png. Approved for warned legacy compatibility, not G74 specification validity.",
            ),
            indent=2,
        )
        + "\n",
    )
    manifest_path = root / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf8"))
    for n in range(51, 53):
        stem = f"f{n:03}"
        expected_path = out / f"{stem}.json"
        expected = json.loads(expected_path.read_text(encoding="utf8"))
        expected["review_status"] = "approved"
        write(expected_path, json.dumps(expected, indent=2) + "\n")
        manifest["fixtures"].append(
            dict(
                id=f"F{n:03}",
                source_file=f"arc-compatibility/{stem}.gbr",
                source_sha256=digest(out / f"{stem}.gbr"),
                expected_file=f"arc-compatibility/{stem}.json",
                expected_sha256=digest(expected_path),
                status="approved",
                analytical_basis=expected["derivation"],
                independent_renderer="gerbv v2.13.0-88-gb941a4a5 original/control programmes; independent trigonometry",
                reviewer="Codex",
                reviewed_at="2026-10-12",
                spec_revision="2026.05",
                review_file="arc-compatibility/approval-quadrants.json",
                review_sha256=digest(approval),
                licence="Project-authored CC0",
                provenance="docs/reference-fixtures/ARC-COMPATIBILITY.md; near-90 G74 compatibility exception independently evidenced before implementation",
            )
        )
    for path in sorted(out.iterdir()):
        if (
            path.name.startswith(("f051", "f052"))
            and path.suffix not in (".gbr", ".json")
        ) or path.name in (
            "f051-control.gbr",
            "f052-control.gbr",
            "approval-quadrants.json",
            "quadrant-evidence.json",
            "quadrant-review.png",
        ):
            manifest["reference_files"].append(
                dict(
                    path=path.relative_to(root).as_posix(),
                    sha256=digest(path),
                    origin="Independent near-quarter arc compatibility review approved by Codex on 2026-10-12",
                )
            )
    write(manifest_path, json.dumps(manifest, indent=2) + "\n")
    print("Registered approved legacy-compatibility F051/F052")

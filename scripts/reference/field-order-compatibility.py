"""Compare unrelated-reader canonical/permuted programmes; preserve approved fixtures."""

import hashlib
import json
import re
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = root / "tests/fixtures/syntax/field-order-reference"
assert not out.exists(), "Independent field-order reference evidence already exists"
out.mkdir()
evidence = []
for fixture_id, source_path in [
    ("F001", "tests/fixtures/gerber/f001-circle-flash.gbr"),
    ("F008", "tests/fixtures/m03/f008.gbr"),
]:
    source = (root / source_path).read_text(encoding="utf8")
    if fixture_id == "F001":
        permuted = source.replace("X05000000Y04000000", "Y04000000X05000000")
    else:
        permuted = source.replace("X4000000Y0D02", "Y0X4000000D02").replace(
            "X0Y4000000I-4000000J0D01", "J0I-4000000Y4000000X0D01"
        )
    drawings = []
    for variant, text in [("canonical", source), ("permuted", permuted)]:
        programme = out / f"{fixture_id.lower()}-{variant}.gbr"
        programme.write_text(text, encoding="utf8", newline="\n")
        svg = out / f"{fixture_id.lower()}-{variant}.svg"
        result = subprocess.run(
            [
                "C:/Program Files/gerbv/bin/gerbv.exe",
                "--export=svg",
                f"--output={svg}",
                "--units=mm",
                "--border=0",
                str(programme),
            ],
            capture_output=True,
            text=True,
            encoding="utf8",
            timeout=30,
        )
        assert result.returncode == 0 and not result.stderr and svg.exists()
        drawings.append(
            re.findall(
                r"<(?:path|circle|rect|ellipse)\b[^>]*>", svg.read_text(encoding="utf8")
            )
        )
        assert drawings[-1]
        evidence.append(
            dict(
                fixture_id=fixture_id,
                variant=variant,
                source_sha256=hashlib.sha256(programme.read_bytes()).hexdigest(),
                svg_sha256=hashlib.sha256(svg.read_bytes()).hexdigest(),
                exit=result.returncode,
                log=result.stdout + result.stderr,
            )
        )
    assert drawings[0] == drawings[1], (
        "Independent reader geometry changed with field order"
    )
table = root / "tests/fixtures/syntax/field-order-compatibility.json"
review = dict(
    reviewer="Codex",
    reviewed_at="2026-10-12",
    tool="gerbv v2.13.0-88-gb941a4a5",
    decision="approved unambiguous coordinate-word compatibility, not canonical Gerber syntax",
    evidence=evidence,
    canonical_and_permuted_geometry_elements_identical=True,
    syntax_table_sha256=hashlib.sha256(table.read_bytes()).hexdigest(),
)
(out / "review.json").write_text(
    json.dumps(review, indent=2) + "\n", encoding="utf8", newline="\n"
)
manifest_path = root / "tests/fixtures/manifest.json"
manifest = json.loads(manifest_path.read_text(encoding="utf8"))
for path in [table, *sorted(out.iterdir())]:
    manifest["reference_files"].append(
        dict(
            path=path.relative_to(root / "tests/fixtures").as_posix(),
            sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
            origin="Independent named-coordinate field-order compatibility truth and gerbv original/control evidence; approved Codex 2026-10-12",
        )
    )
manifest_path.write_text(
    json.dumps(manifest, indent=2) + "\n", encoding="utf8", newline="\n"
)
print(
    "PASS: gerbv canonical/permuted F001/F008 geometry identical; syntax table/evidence independently recorded before implementation"
)

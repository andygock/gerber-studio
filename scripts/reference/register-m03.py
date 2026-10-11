"""Record Andy's explicit 2026-10-11 approval; never infer approval from a test result."""

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "tests/fixtures"
manifest_path = ROOT / "manifest.json"
manifest = json.loads(manifest_path.read_text())
assert not any(f["id"] == "F007" for f in manifest["fixtures"]), (
    "M03 is already registered; do not rewrite frozen references"
)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


approval = ROOT / "m03/approval.json"
approval.write_text(
    json.dumps(
        {
            "reviewer": "Andy",
            "reviewed_at": "2026-10-11",
            "fixtures": [f"F{i:03}" for i in range(7, 20)],
            "decision": "approved",
            "evidence": "docs/reference-fixtures/M03-REVIEW.md and paired analytical/Tracespace review-sheet.png; explicit user reply Approve F007–F019",
        },
        indent=2,
    )
    + "\n",
    encoding="utf8",
    newline="\n",
)
for entry in json.loads((ROOT / "m03/index.json").read_text()):
    expected_path = ROOT / "m03" / entry["expected"]
    expected = json.loads(expected_path.read_text())
    expected["review_status"] = "approved"
    expected_path.write_text(
        json.dumps(expected, indent=2) + "\n", encoding="utf8", newline="\n"
    )
    source = ROOT / "m03" / entry["source"]
    manifest["fixtures"].append(
        {
            "id": entry["id"],
            "source_file": source.relative_to(ROOT).as_posix(),
            "source_sha256": digest(source),
            "expected_file": expected_path.relative_to(ROOT).as_posix(),
            "expected_sha256": digest(expected_path),
            "status": "approved",
            "analytical_basis": expected["derivation"],
            "independent_renderer": "gerber-to-svg 4.2.8; sharp 0.35.5; m03-render.ts; check_m03.py ezdxf 1.4.3 independent entity area reconstruction",
            "reviewer": "Andy",
            "reviewed_at": "2026-10-11",
            "spec_revision": "2026.05",
            "review_file": "m03/approval.json",
            "review_sha256": digest(approval),
            "licence": "Project-authored analytical fixtures",
            "provenance": "Independent mathematical constructions before production implementation; docs/reference-fixtures/M03-REVIEW.md",
        }
    )
for path in sorted((ROOT / "m03").iterdir()):
    if path.suffix in (".svg", ".dxf", ".png") or path.name in (
        "index.json",
        "viewer-evidence.json",
        "approval.json",
    ):
        manifest.setdefault("reference_files", []).append(
            {
                "path": path.relative_to(ROOT).as_posix(),
                "sha256": digest(path),
                "origin": "M03 independent analytical/external reference; approved by Andy 2026-10-11",
            }
        )
manifest_path.write_text(
    json.dumps(manifest, indent=2) + "\n", encoding="utf8", newline="\n"
)

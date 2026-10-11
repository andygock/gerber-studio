"""Record draft evidence explicitly. Refuses to replace approved reference manifests."""

import hashlib
import json
from pathlib import Path
import shutil

root = Path(__file__).resolve().parents[2]
fixtures = root / "tests/fixtures"
manifest_path = fixtures / "manifest.json"
manifest = json.loads(manifest_path.read_text())
if any(
    f["status"] == "approved" for f in manifest["fixtures"] + manifest["assemblies"]
):
    raise RuntimeError(
        "Approved references are frozen; follow independent baseline review procedure"
    )
destination = fixtures / "reference"
destination.mkdir(exist_ok=True)
for source_dir in ["reference-candidate", "reference-viewer", "reference-audit"]:
    for source in (root / "artifacts" / source_dir).iterdir():
        if source.is_file():
            shutil.copyfile(source, destination / source.name)
generated = destination / "generated-gerber"
generated.mkdir(exist_ok=True)
for source in (root / "artifacts/reference-candidate/gerber").glob("*.gbr"):
    shutil.copyfile(source, generated / source.name)
manifest["reference_files"] = []
for path in sorted(
    list(destination.rglob("*")) + list((fixtures / "syntax").glob("*"))
):
    if path.is_file():
        manifest["reference_files"].append(
            {
                "path": path.relative_to(fixtures).as_posix(),
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "origin": "Independent analytical builder / Tracespace audit; DRAFT, awaiting reviewer",
            }
        )
manifest_path.write_text(
    json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n"
)
print("Draft evidence copied and hashed. No fixture approvals changed.")

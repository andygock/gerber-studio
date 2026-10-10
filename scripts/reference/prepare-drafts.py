"""Explicit one-time draft migration to the 2026.05 FS syntax; no approval."""

import hashlib
import json
from pathlib import Path
import re
import zipfile

root = Path(__file__).resolve().parents[2] / "tests/fixtures"
manifest = json.loads((root / "manifest.json").read_text())
if any(
    entry["status"] == "approved"
    for entry in manifest["fixtures"] + manifest["assemblies"]
):
    raise RuntimeError(
        "Approved source changes require independent review; migration refused"
    )
legacy = root / "syntax"
legacy.mkdir(exist_ok=True)
for fixture in manifest["fixtures"]:
    path = root / fixture["source_file"]
    source = path.read_text()
    if "%FSLAX24Y24*%" not in source:
        continue
    if fixture["id"] == "F001":
        (legacy / "legacy-format-24.gbr").write_text(
            source, encoding="utf-8", newline="\n"
        )
    migrated = source.replace("%FSLAX24Y24*%", "%FSLAX26Y26*%")
    migrated = re.sub(
        r"(?m)^([XY][^\n]*)$",
        lambda line: re.sub(
            r"([XY])([+-]?\d+)", lambda m: m[1] + f"{int(m[2]) * 100:08d}", line[0]
        ),
        migrated,
    )
    path.write_text(migrated, encoding="utf-8", newline="\n")
archive_path = root / manifest["assemblies"][0]["archive_file"]
with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
    for fixture in manifest["fixtures"]:
        if fixture["id"] in ["F005", "F006"]:
            entry = zipfile.ZipInfo(
                Path(fixture["source_file"]).name, date_time=(2026, 10, 11, 0, 0, 0)
            )
            entry.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(entry, (root / fixture["source_file"]).read_bytes())
for fixture in manifest["fixtures"]:
    fixture["source_sha256"] = hashlib.sha256(
        (root / fixture["source_file"]).read_bytes()
    ).hexdigest()
manifest["assemblies"][0]["archive_sha256"] = hashlib.sha256(
    archive_path.read_bytes()
).hexdigest()
(root / "manifest.json").write_text(
    json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n"
)
print(
    "Draft inputs now use FS26, same physical geometry; A001 sources replaced, approval unchanged"
)

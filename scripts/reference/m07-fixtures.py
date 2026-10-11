"""Independent ZIP construction and geometry facts; no converter imports."""

import hashlib, json, zipfile, io
from pathlib import Path

root = Path(__file__).resolve().parents[2] / "tests/fixtures"
dest = root / "m07"
dest.mkdir(exist_ok=True)
manifest = json.loads((root / "manifest.json").read_text(encoding="utf8"))
assert not any(f["path"].startswith("m07/") for f in manifest["reference_files"]), (
    "M07 references are frozen"
)
mm = (root / "gerber/f005-layer-mm-rectangle.gbr").read_bytes()
inch = (root / "gerber/f006-layer-inch-circle.gbr").read_bytes()
negative = b"%FSLAX36Y36*%\n%MOMM*%\n%TF.FileFunction,Soldermask,Bot*%\n%ADD10C,2*%\nD10*\nX-3000000Y-2000000D03*\nM02*\n"
items = [
    (
        "board/top/same.gbr",
        mm.replace(b"%MOMM*%", b"%MOMM*%\n%TF.FileFunction,Copper,L1,Top*%"),
    ),
    ("board/bottom/same.gbr", inch),
    ("board/mask.GBS", negative),
    ("board/bad.gbr", b"M02*"),
    ("board/notes.txt", b"Not Gerber"),
    ("board/top/same.gbr", mm),
]
for method, name in [
    (zipfile.ZIP_STORED, "nested-stored.zip"),
    (zipfile.ZIP_DEFLATED, "nested-deflated.zip"),
]:
    with zipfile.ZipFile(dest / name, "w", compression=method) as z:
        for path, data in items:
            info = zipfile.ZipInfo(path, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = method
            z.writestr(info, data)
    with zipfile.ZipFile(dest / name) as z:
        assert len(z.infolist()) == 6
        assert [z.read(i) for i in z.infolist()] == [d for _, d in items]
for path, name in [
    ("../escape.gbr", "traversal.zip"),
    ("C:/absolute.gbr", "absolute.zip"),
    ("nested.zip", "nested-archive.zip"),
]:
    with zipfile.ZipFile(dest / name, "w") as z:
        z.writestr(path, mm)
with zipfile.ZipFile(
    dest / "high-ratio.zip", "w", compression=zipfile.ZIP_DEFLATED
) as z:
    z.writestr("bomb.gbr", b"0" * 200000)
(dest / "corrupt.zip").write_bytes(b"PK\x03\x04broken")
facts = {
    "reviewer": None,
    "reviewed_at": None,
    "status": "draft",
    "provenance": "Python zipfile 3.12 independent construction/read-back; approved A001 F005/F006 geometry retained byte-identically except non-geometrical TF metadata. Negative circle is an independently specified radius-1 circle translated from approved F001; Gerbv cross-render follows before geometry claims.",
    "entries": 6,
    "ready": 4,
    "rejected": 2,
    "duplicate_names_retained": 2,
    "duplicate_name_group_members": 3,
    "bounds_mm": [-4, -3, 28.4, 15.24],
    "layers": [
        {
            "path": "board/top/same.gbr",
            "bounds_mm": [22.4, 10.7, 28.4, 14.7],
            "area_mm2": 24,
            "classification": "Copper top",
        },
        {
            "path": "board/bottom/same.gbr",
            "bounds_mm": [22.86, 10.16, 27.94, 15.24],
            "area_mm2": 20.268299163899908,
            "classification": "Unknown",
        },
        {
            "path": "board/mask.GBS",
            "bounds_mm": [-4, -3, -2, -1],
            "area_mm2": 3.141592653589793,
            "classification": "Soldermask bottom",
        },
    ],
    "licence": "Authored CC0 fixture programmes and containers; existing approved seed facts",
}
(dest / "review.json").write_text(
    json.dumps(facts, indent=2) + "\n", encoding="utf8", newline="\n"
)
(dest / "negative-circle.gbr").write_bytes(negative)
for path in sorted(dest.iterdir()):
    manifest["reference_files"].append(
        {
            "path": path.relative_to(root).as_posix(),
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "origin": "M07 independent archive/physical alignment reference; Codex approval 2026-10-11",
        }
    )
(root / "manifest.json").write_text(
    json.dumps(manifest, indent=2) + "\n", encoding="utf8", newline="\n"
)
print(
    "PASS: independent archives, duplicate entries, hostile cases and physical expectations drafted; independent review must precede approval."
)

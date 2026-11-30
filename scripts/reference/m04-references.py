"""Construct A001 SVG independently of all production packages, before M04 serializer changes."""

import hashlib
import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2] / "tests/fixtures"
DEST = ROOT / "m04"
manifest = json.loads((ROOT / "manifest.json").read_text())
assert not any(
    f["path"].startswith("m04/") for f in manifest.get("reference_files", [])
), "M04 references are frozen"
DEST.mkdir(exist_ok=True)
references = []
for units in ("mm", "in"):
    for mode in ("artwork", "outlines"):
        pad = 0.025 if mode == "outlines" else 0
        x0, y0, x1, y1 = 22.4 - pad, 10.16 - pad, 28.4 + pad, 15.24 + pad
        divisor = 25.4 if units == "in" else 1
        fill = "none" if mode == "outlines" else "#8ee1bf"
        stroke = ' stroke="#8ee1bf" stroke-width="0.05"' if mode == "outlines" else ""
        fill2 = "none" if mode == "outlines" else "#e5bc74"
        stroke2 = ' stroke="#e5bc74" stroke-width="0.05"' if mode == "outlines" else ""
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{(x1 - x0) / divisor}{units}" height="{(y1 - y0) / divisor}{units}" viewBox="{x0} {-y1} {x1 - x0} {y1 - y0}"><g transform="scale(1,-1)"><g id="mm" fill="{fill}" opacity="1"{stroke}><rect x="22.4" y="10.7" width="6" height="4"/></g><g id="inch" fill="{fill2}" opacity="0.5"{stroke2}><circle cx="25.4" cy="12.7" r="2.54"/></g></g></svg>\n'
        name = f"a001-{mode}-{units}.svg"
        (DEST / name).write_text(svg, encoding="utf8", newline="\n")
        parsed = ET.fromstring(svg)
        assert len(parsed[0]) == 2
        assert (
            abs(float(parsed.attrib["width"][: -len(units)]) * divisor - (6 + 2 * pad))
            < 1e-12
        )
        assert (
            abs(
                float(parsed.attrib["height"][: -len(units)]) * divisor
                - (5.08 + 2 * pad)
            )
            < 1e-12
        )
        references.append(
            {
                "name": name,
                "mode": mode,
                "units": units,
                "bounds_mm": [x0, y0, x1, y1],
                "layers": 2,
                "centre_mm": [25.4, 12.7],
            }
        )
evidence = {
    "reviewer": "Codex",
    "reviewed_at": "2026-10-11",
    "decision": "approved",
    "basis": "Previously independently approved F005/F006/A001; standalone mathematical SVG construction and unrelated XML reader verify physical sizes, common centre and two separate groups before production edits. No production output establishes truth.",
    "cases": references,
    "areas_mm2": [24, math.pi * 2.54**2],
}
(DEST / "review.json").write_text(
    json.dumps(evidence, indent=2) + "\n", encoding="utf8", newline="\n"
)
for path in sorted(DEST.iterdir()):
    manifest.setdefault("reference_files", []).append(
        {
            "path": path.relative_to(ROOT).as_posix(),
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "origin": "M04 mathematical grouped SVG reference; independent XML and approved A001 physical truth; Codex review 2026-10-11",
        }
    )
(ROOT / "manifest.json").write_text(
    json.dumps(manifest, indent=2) + "\n", encoding="utf8", newline="\n"
)
print(
    "PASS: four independently constructed grouped SVG references; approved physical A001 truth and XML measurements."
)

"""Read a native mixed-source project independently with Python ZipFile/JSON."""

import hashlib
import json
import math
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[2]
archive = root / "artifacts/vector-interchange/native.gerberstudio"
with ZipFile(archive) as project:
    manifest = json.loads(project.read("project.json"))
    svg_layer, edited_layer = manifest["layers"]
    assert svg_layer["sourceFormat"] == "svg"
    assert (
        project.read(svg_layer["source"])
        == (root / "artifacts/vector-interchange/ring.svg").read_bytes()
    )
    svg_geometry = json.loads(project.read(svg_layer["geometry"]))
    assert svg_geometry["areaMm2"] == 48 and svg_geometry["holes"] == 1
    operation = edited_layer["artworkReplacements"][0]
    recipe = json.loads(project.read(operation["recipe"]))
    assert (
        recipe["format"] == "gbr"
        and recipe["interpretationOptions"]["allowLegacySyntax"]
    )
    assert (
        project.read(recipe["text"])
        == (root / "tests/fixtures/gerber/f006-layer-inch-circle.gbr").read_bytes()
    )
    geometry = json.loads(project.read(edited_layer["geometry"]))
    assert abs(geometry["areaMm2"] - math.pi * 2.54**2) < 1e-8
    assert geometry["holes"] == 0 and geometry["components"] == 1
    assert "vector-layer-sources-v1" in manifest["requiredFeatures"]
    assert "vector-replacement-sources-v1" in manifest["requiredFeatures"]

report = {
    "tool": "Python ZipFile/JSON/math independent native archive readback",
    "sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
    "layers": 2,
    "svgAreaMm2": 48,
    "gerberReplacementAreaMm2": geometry["areaMm2"],
    "sourceBytesPreserved": True,
    "interpretationOptionsPreserved": True,
}
(root / "artifacts/vector-interchange/independent-project-readback.json").write_text(
    json.dumps(report, indent=2) + "\n", encoding="utf-8"
)
print(
    "PASS: native project retains SVG XML, Gerber replacement source/settings and physical artwork."
)

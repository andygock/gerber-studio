"""Read native project downloads with Python's unrelated ZIP/JSON/hash implementations.

Only the frozen F004/A001 demonstration is asserted here. This persistence readback
does not approve new geometry or use production-generated values as reference truth.
"""

import hashlib
import json
import math
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


def verify(path: Path) -> dict:
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        entries = archive.infolist()
        assert len({entry.filename for entry in entries}) == len(entries)
        assert all(entry.compress_type == ZIP_DEFLATED for entry in entries)
        for entry in entries:
            if entry.filename != "project.json":
                expected_hash = Path(entry.filename).stem
                assert hashlib.sha256(archive.read(entry)).hexdigest() == expected_hash
        manifest = json.loads(archive.read("project.json"))
        assert manifest["format"] == "gerber-studio-project"
        assert manifest["version"] == 1
        assert manifest["worldUnits"] == "mm" and manifest["axis"] == "Y-up"
        assert len(manifest["layers"]) == 3
        assert "history" not in manifest and "clipboard" not in manifest
        expected = {
            "f004-clear-hole.gbr": ("mm", 48, 1),
            "f005-layer-mm-rectangle.gbr": ("mm", 24, 0),
            "f006-layer-inch-circle.gbr": ("in", math.pi * 2.54**2, 0),
        }
        for layer in manifest["layers"]:
            units, area, holes = expected.pop(layer["sourceName"])
            assert layer["sourceUnits"] == units
            assert "parseResult" not in layer and "processingMs" not in layer
            assert (
                archive.read(layer["source"])
                == Path("tests/fixtures/gerber", layer["sourceName"]).read_bytes()
            )
            geometry = json.loads(archive.read(layer["geometry"]))
            assert math.isclose(geometry["areaMm2"], area, rel_tol=0, abs_tol=1e-10)
            assert geometry["holes"] == holes and geometry["components"] == 1
            if units == "in":
                circle = geometry["contours"][0]
                assert circle["kind"] == "circle"
                assert circle["centre"] == {"x": 25.4, "y": 12.7}
                assert math.isclose(circle["radius"], 2.54, abs_tol=1e-12)
            elif layer["sourceName"].startswith("f005"):
                assert geometry["boundsMm"] == {
                    "min": {"x": 22.4, "y": 10.7},
                    "max": {"x": 28.4, "y": 14.7},
                }
            else:
                assert geometry["contourParents"] == [None, 0]
        assert not expected
        assert manifest["viewer"]["camera"]["pixelsPerMm"] > 0
        return {
            "path": str(path),
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "compressed_bytes": path.stat().st_size,
            "expanded_bytes": sum(entry.file_size for entry in entries),
            "entries": len(entries),
        }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit("Supply native F004/A001 .gerberstudio downloads.")
    print(json.dumps([verify(Path(argument)) for argument in sys.argv[1:]], indent=2))

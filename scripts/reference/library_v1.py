"""Author the first portable-format fixture independently of the application codec."""

import hashlib
import json
import math
import zipfile
from pathlib import Path


def main():
    geometry = {
        "shapes": [],
        "contours": [
            {"kind": "circle", "centre": {"x": 0, "y": 0}, "radius": 1, "depth": 0}
        ],
        "contourParents": [None],
        "boundsMm": {"min": {"x": -1, "y": -1}, "max": {"x": 1, "y": 1}},
        "areaMm2": math.pi,
        "holes": 0,
        "components": 1,
        "toleranceMm": 0.005,
        "approximated": False,
    }
    records = {
        "id": "v1-reference",
        "generation": 1,
        "exportedGeneration": 1,
        "entries": [
            {
                "id": "circle-entry",
                "current": "circle-revision",
                "revisions": [
                    {
                        "id": "circle-revision",
                        "name": "Version 1 circle",
                        "notes": "Independent radius-one reference",
                        "tags": ["migration"],
                        "created": "2026-10-15T00:00:00.000Z",
                        "geometry": geometry,
                        "anchor": {"x": 0, "y": 0},
                    }
                ],
            }
        ],
        "rules": [],
        "extensions": {"reference": {"retain": True}},
    }
    data = json.dumps(records, separators=(",", ":")).encode("utf-8")
    manifest = {
        "format": "gerber-studio-aperture-library",
        "major": 1,
        "minor": 0,
        "units": "mm",
        "axis": "Y-up",
        "required": ["local-mm-contours-v1", "geometry-rules-v1"],
        "members": {"records.json": hashlib.sha256(data).hexdigest()},
    }
    path = Path("tests/fixtures/aperture-library/v1-library.gsaplib")
    # Stable member timestamps make the fixture reproducible; future migrations must continue to read it.
    with zipfile.ZipFile(path, "w") as archive:
        for name, payload in [
            ("manifest.json", json.dumps(manifest).encode("utf-8")),
            ("records.json", data),
        ]:
            info = zipfile.ZipInfo(name, (2026, 10, 15, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, payload)
    print(hashlib.sha256(path.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()

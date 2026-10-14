"""Read drawing DXF outputs with unrelated ezdxf against pre-implementation centre/radius truth."""

import math
import hashlib
import json
import sys
from pathlib import Path
from zipfile import ZipFile

import ezdxf


def verify(name: str, centres: list[tuple[float, float]]) -> None:
    document = ezdxf.readfile(Path("artifacts/drawing") / f"{name}.dxf")
    audit = document.audit()
    assert not audit.errors and not audit.fixes, audit.errors
    assert document.header["$INSUNITS"] == 4
    entities = list(document.modelspace())
    assert len(entities) == len(centres)
    remaining = centres.copy()
    for entity in entities:
        assert entity.dxftype() == "CIRCLE"
        assert math.isclose(entity.dxf.radius, 1, abs_tol=1e-9)
        centre = entity.dxf.center
        found = next(
            (
                expected
                for expected in remaining
                if math.hypot(centre.x - expected[0], centre.y - expected[1]) < 1e-9
            ),
            None,
        )
        assert found is not None, centre
        remaining.remove(found)
    assert not remaining


verify("rectangular", [(x, y) for y in (0, 20) for x in (0, 10, 20)])
verify("polar", [(5, 0), (0, 5), (-5, 0), (0, -5)])
print(
    f"PASS independent ezdxf {ezdxf.__version__} circle centres/radii, units and AUDIT."
)

# Optional actual browser Blob download: stdlib ZIP/JSON/hash inspection, no production codec imports.
if len(sys.argv) > 1:
    with ZipFile(sys.argv[1]) as archive:
        manifest = json.loads(archive.read("project.json"))
        assert "editable-drawings-v1" in manifest["requiredFeatures"]
        assert "polar-arrays-v1" in manifest["requiredFeatures"]
        layer = manifest["layers"][0]
        assert len(layer["drawings"]) == 2
        rectangle, circle = layer["drawings"]
        assert rectangle["primitive"] == {
            "kind": "rectangle",
            "origin": {"x": 0, "y": 0},
            "width": 8,
            "height": 6,
            "angle": 0,
        }
        assert circle["polarity"] == "clear" and circle["enabled"]
        assert circle["primitive"] == {
            "kind": "circle",
            "centre": {"x": 5, "y": 3},
            "radius": 0.4,
        }
        assert circle["array"] == {
            "kind": "polar",
            "count": 4,
            "centre": {"x": 4, "y": 3},
            "sweep": 360,
            "rotateItems": False,
        }
        geometry = json.loads(archive.read(layer["geometry"]))
        baseline = json.loads(archive.read(layer["drawingBase"]))
        assert baseline["contours"] == []
        assert geometry["holes"] == 4 and geometry["components"] == 1
        assert math.isclose(
            geometry["areaMm2"], 48 - 4 * math.pi * 0.4**2, abs_tol=1e-8
        )
        assert geometry["boundsMm"] == {
            "min": {"x": 0, "y": 0},
            "max": {"x": 8, "y": 6},
        }
        for name in archive.namelist():
            if name != "project.json":
                assert hashlib.sha256(archive.read(name)).hexdigest() == Path(name).stem
    print(
        "PASS actual native project definitions, array, baseline, material and asset hashes."
    )

"""Read production DXFs against frozen independent truth without production imports."""

import json
import hashlib
import math
from pathlib import Path

import ezdxf

ROOT = Path(__file__).resolve().parents[2]
manifest = json.loads(
    (ROOT / "tests/fixtures/stencil-preparation/manifest.json").read_text()
)
for name, truth in manifest.items():
    if name != "review":
        assert (
            hashlib.sha256(
                (ROOT / f"tests/fixtures/stencil-preparation/{name}.dxf").read_bytes()
            ).hexdigest()
            == truth["sha256"]
        )
for path in sorted((ROOT / "artifacts/stencil-preparation").glob("*.dxf")):
    truth = manifest[path.stem]
    doc = ezdxf.readfile(path)
    assert doc.units == 4
    audit = doc.audit()
    assert not audit.errors and not audit.fixes
    areas = []
    for entity in doc.modelspace():
        if entity.dxftype() == "CIRCLE":
            areas.append(math.pi * entity.dxf.radius**2)
        elif entity.dxftype() == "LWPOLYLINE":
            assert entity.closed
            points = list(entity.get_points("xy"))
            areas.append(
                abs(
                    sum(
                        a[0] * b[1] - a[1] * b[0]
                        for a, b in zip(points, points[1:] + points[:1])
                    )
                )
                / 2
            )
    assert len(areas) == truth["boundaries"]
    actual = max(areas) - min(areas) if path.stem == "ring" else sum(areas)
    assert math.isclose(actual, truth["areaMm2"], abs_tol=1e-5), (path, actual)
    print(f"PASS {path.stem}: independent area/units/closed boundaries/AUDIT")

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
production = ROOT / "artifacts/stencil-preparation"
assert all(
    (production / f"{name}.dxf").is_file() for name in manifest if name != "review"
)
for path in sorted(production.glob("*.dxf")):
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

# Optional native-download evidence is read directly, independently of the application's project codec.
native = ROOT / "artifacts/stencil-preparation-native.gerberstudio"
if native.exists():
    import zipfile

    with zipfile.ZipFile(native) as archive:
        project = json.loads(archive.read("project.json"))
        assert project["worldUnits"] == "mm" and project["axis"] == "Y-up"
        reference = project["layers"][0]["geometry"]
        payload = archive.read(reference)
        assert hashlib.sha256(payload).hexdigest() in reference
        geometry = json.loads(payload)
        assert len(geometry["contours"]) == 6 and geometry["holes"] == 0
        areas = []
        for contour in geometry["contours"]:
            assert contour["kind"] == "path" and contour["depth"] == 0
            points = contour["vertices"]
            assert all(p[2] == 0 for p in points)
            areas.append(
                abs(
                    sum(
                        a[0] * b[1] - a[1] * b[0]
                        for a, b in zip(points, points[1:] + points[:1])
                    )
                )
                / 2
            )
        assert math.isclose(sum(areas), 40, abs_tol=1e-10)
        assert geometry["boundsMm"] == {
            "min": {"x": 0, "y": 2},
            "max": {"x": 10, "y": 8},
        }
        print(
            "PASS native project: source-independent six-window area/bounds/units/hash readback"
        )

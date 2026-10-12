"""Independent stencil truth: no production imports; ezdxf plus elementary algebra."""

import hashlib
import json
from pathlib import Path

import ezdxf
from ezdxf.math import area, bulge_to_arc

DEST = Path("tests/fixtures/stencil")
DEST.mkdir(parents=True, exist_ok=True)


def rectangle(space, bounds, layer="OPENINGS"):
    x0, y0, x1, y1 = bounds
    return space.add_lwpolyline(
        [(x0, y0), (x1, y0), (x1, y1), (x0, y1)],
        close=True,
        dxfattribs={"layer": layer},
    )


def drawing(name, units, loops):
    # The unrelated library checks source syntax independently of the application importer.
    doc = ezdxf.new("R2013")
    doc.units = units
    doc.layers.new("OPENINGS")
    for bounds in loops:
        rectangle(doc.modelspace(), bounds)
    audit = doc.audit()
    assert not audit.errors and not audit.fixes
    path = DEST / name
    doc.saveas(path)
    reread = ezdxf.readfile(path)
    assert len(reread.modelspace()) == len(loops)
    return {
        "source": str(path).replace("\\", "/"),
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "loopAreasDrawingUnits": [
            area(e.get_points("xy")) for e in reread.modelspace()
        ],
    }


entries = [
    drawing("units-mm.dxf", 4, [(0, 0, 50.8, 25.4), (19.05, 6.35, 31.75, 19.05)]),
    drawing("units-in.dxf", 1, [(0, 0, 2, 1), (0.75, 0.25, 1.25, 0.75)]),
    drawing(
        "windows.dxf", 4, [(0, 0, 12, 8), (1, 1, 4, 7), (5, 1, 8, 7), (9, 1, 11, 7)]
    ),
]
assert abs(entries[0]["loopAreasDrawingUnits"][0] - 1290.32) < 1e-9
assert abs(entries[0]["loopAreasDrawingUnits"][1] - 161.29) < 1e-9
assert entries[2]["loopAreasDrawingUnits"] == [96, 18, 18, 12]
centre, _, _, radius = bulge_to_arc((0, 0), (4, 0), 1)
assert tuple(centre) == (2, 0) and radius == 2
# These expectations come from independent algebra; never substitute measurements produced by the app.
manifest = {
    "id": "S001",
    "status": "approved",
    "reviewer": "Codex; independent read-only reference-design agent and parent",
    "date": "2026-10-13",
    "tool": f"ezdxf {ezdxf.__version__}",
    "licence": "Project-authored mathematical fixtures",
    "evidence": "Independent ezdxf construction/readback/AUDIT and rectangle shoelace areas; no production imports",
    "sources": entries,
    "unitsExpected": {"areaMm2": 1129.03, "bounds": [0, 0, 50.8, 25.4], "holes": 1},
    "windowsExpected": {"areaMm2": 48, "bounds": [0, 0, 12, 8], "holes": 3},
    "alignment": {
        "source": [[10, 20], [30, 20]],
        "target": [[100, 50], [100, 70]],
        "angleDegrees": 90,
        "translation": [120, 40],
        "windowBounds": [112, 40, 120, 52],
    },
    "subtractionAreasMm2": [196, 152],
    "overlapUnionAreaMm2": 24,
    "semicircle": {
        "radius": 2,
        "areaFormula": "2*pi",
        "bounds": [0, -2, 4, 0],
        "mirroredBounds": [-4, -2, 0, 0],
    },
}
(DEST / "manifest.json").write_text(
    json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
)
print(
    json.dumps(
        {"tool": manifest["tool"], "audit": "PASS", "entries": entries}, indent=2
    )
)

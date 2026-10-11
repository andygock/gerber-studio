"""Independent DXF read-back: structure, units and analytically specified geometry."""

import json
import math
from pathlib import Path
import sys
import ezdxf
from ezdxf import bbox

root = Path(__file__).resolve().parents[2]
directory = (
    Path(sys.argv[1]) if len(sys.argv) > 1 else root / "tests/fixtures/reference"
)
measurements = json.loads((directory / "analytical-measurements.json").read_text())
for fixture_id, expected in measurements.items():
    doc = ezdxf.readfile(directory / f"{fixture_id.lower()}-analytical.dxf")
    auditor = doc.audit()
    assert not auditor.errors and not auditor.fixes, (
        fixture_id,
        auditor.errors,
        auditor.fixes,
    )
    assert doc.dxfversion == "AC1027" and doc.units == 4
    entities = list(doc.modelspace())
    bounds = bbox.extents(entities)
    actual = [bounds.extmin.x, bounds.extmin.y, bounds.extmax.x, bounds.extmax.y]
    assert all(abs(a - b) < 1e-9 for a, b in zip(actual, expected["bounds_mm"])), (
        fixture_id,
        actual,
    )
    if fixture_id in ("F001", "F006"):
        assert len(entities) == 1 and entities[0].dxftype() == "CIRCLE"
        area = math.pi * entities[0].dxf.radius ** 2
    elif fixture_id == "F003":
        points = list(entities[0].get_points("xyb"))
        assert points == [(1, 0.5, 0), (3, 0.5, 1), (3, 1.5, 0), (1, 1.5, 1)]
        area = 2 + math.pi / 4
    else:
        signed_areas = []
        for entity in entities:
            assert entity.dxftype() == "LWPOLYLINE" and entity.closed
            vertices = list(entity.get_points("xy"))
            signed_areas.append(
                sum(
                    p[0] * q[1] - q[0] * p[1]
                    for p, q in zip(vertices, vertices[1:] + vertices[:1])
                )
                / 2
            )
        area = sum(signed_areas)
        assert len(entities) == expected["holes"] + 1
    assert abs(area - expected["area_mm2"]) < 1e-9, (fixture_id, area)
    print(
        f"PASS {fixture_id}: AC1027, mm, zero audit errors/fixes, bounds, area and contours"
    )
print(f"ezdxf {ezdxf.__version__}: {len(measurements)} analytical references checked")

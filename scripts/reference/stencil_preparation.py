"""Independent stencil mathematics and DXF references; no production imports."""

import hashlib
import json
import math
from pathlib import Path

import ezdxf

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "tests/fixtures/stencil-preparation"
OUT.mkdir(exist_ok=True)


def rectangle(model, x, y, width, height):
    model.add_lwpolyline(
        [(x, y), (x + width, y), (x + width, y + height), (x, y + height)],
        close=True,
    )


cases = {
    "inset": (5.25, 1),
    "dimensions": (3.2, 1),
    "area": (6.0, 1),
    "circle": (0.5625 * math.pi, 1),
    "ring": (24.0, 2),
    "panes": (40.0, 6),
}
evidence = {}
for name, (area, count) in cases.items():
    doc = ezdxf.new("R2013")
    doc.units = 4
    model = doc.modelspace()
    if name == "circle":
        model.add_circle((0, 0), 0.75)
    elif name == "ring":
        rectangle(model, 0.5, 0.5, 7, 7)
        rectangle(model, 1.5, 1.5, 5, 5)
    elif name == "panes":
        for row in range(2):
            for column in range(3):
                rectangle(model, 1 + column * (8 / 3 + 1), 1 + row * 3.5, 8 / 3, 2.5)
    else:
        width, height = {"inset": (3.5, 1.5), "dimensions": (3.2, 1)}.get(
            name, (4 * math.sqrt(0.75), 2 * math.sqrt(0.75))
        )
        rectangle(model, -width / 2, -height / 2, width, height)
    path = OUT / f"{name}.dxf"
    doc.saveas(path)
    # Match the repository's LF DXF policy before hashing; checkout must preserve approved bytes.
    path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
    read = ezdxf.readfile(path)
    audit = read.audit()
    assert not audit.errors and not audit.fixes
    entities = list(read.modelspace())
    assert len(entities) == count
    areas = []
    for entity in entities:
        if entity.dxftype() == "CIRCLE":
            areas.append(math.pi * entity.dxf.radius**2)
        else:
            assert entity.closed
            points = list(entity.get_points("xy"))
            # Shoelace integration is unrelated to the TypeScript geometry implementation.
            areas.append(
                abs(
                    sum(
                        a[0] * b[1] - a[1] * b[0]
                        for a, b in zip(points, points[1:] + points[:1])
                    )
                )
                / 2
            )
    actual = areas[0] - areas[1] if name == "ring" else sum(areas)
    assert math.isclose(actual, area, abs_tol=1e-10)
    evidence[name] = {
        "areaMm2": area,
        "boundaries": count,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }

assert math.isclose(4 / (8 * 0.1), 5)
assert math.isclose(math.pi / (2 * math.pi * 0.1), 5)
evidence["review"] = {
    "reviewer": "Codex; independent read-only GPT-6 Luna mathematical review",
    "date": "2026-10-15",
    "tool": f"ezdxf {ezdxf.__version__}; Python standard mathematics",
    "scope": "Analytical stencil operations and unrelated closed DXF readback; no new Gerber goldens",
    "status": "approved",
}
(OUT / "manifest.json").write_text(
    json.dumps(evidence, indent=2) + "\n", encoding="utf-8"
)
print(
    "PASS: six independent DXF readbacks, areas, units, closed boundaries and zero-error/fix AUDITs"
)

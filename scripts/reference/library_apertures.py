"""Independent aperture-replacement expectations; no application/package imports."""

import hashlib
import json
from pathlib import Path

import ezdxf


def main():
    # Two 4x2 flashes centred at x=0 and x=2 union to 12. Replacing only the first
    # with a 2x2 square gives 4+8-2=10; the retained flash must not be cut away.
    assert 4 * 2 + 4 * 2 - 2 * 2 == 12
    assert 2 * 2 + 4 * 2 - 1 * 2 == 10
    # Ordered clear 4x2, followed by a dark 2x2 restoration in an 8x8 plate.
    assert 8 * 8 - 4 * 2 + 2 * 2 == 60
    # Local centre (2,0), X mirror, 90-degree rotation, scale 2, origin (10,20).
    centre = (10, 20 - 2 * 2)
    assert centre == (10, 16)
    output = Path("tests/fixtures/aperture-library")
    output.mkdir(parents=True, exist_ok=True)
    cases = [
        ("overlap", [(-1, -1), (4, -1), (4, 1), (-1, 1)], 10),
        ("transformed", [(9, 14), (11, 14), (11, 18), (9, 18)], 8),
    ]
    records = []
    for name, points, expected in cases:
        doc = ezdxf.new("R2013")
        doc.units = 4
        doc.modelspace().add_lwpolyline(points, close=True)
        path = output / f"{name}.dxf"
        doc.saveas(path)
        path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
        restored = ezdxf.readfile(path)
        audit = restored.audit()
        assert not audit.errors and not audit.fixes
        vertices = list(restored.modelspace().query("LWPOLYLINE")[0].get_points("xy"))
        area = (
            abs(
                sum(
                    a[0] * b[1] - b[0] * a[1]
                    for a, b in zip(vertices, vertices[1:] + vertices[:1])
                )
            )
            / 2
        )
        assert area == expected
        records.append(
            {
                "file": path.name,
                "areaMm2": area,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            }
        )
    (output / "manifest.json").write_text(
        json.dumps(
            {
                "reviewer": "Codex",
                "date": "2026-10-15",
                "status": "approved analytic DXF references",
                "evidence": "Independent rectangle algebra, Python arithmetic and unrelated ezdxf readback/AUDIT. Not a Gerber-source golden approval.",
                "ezdxf": ezdxf.__version__,
                "cases": records,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(
        "PASS independent overlap=10, ordered polarity=60, transform=8 mm²; two DXF readbacks/AUDITs"
    )


if __name__ == "__main__":
    main()

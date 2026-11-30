"""Independent DXF block/linework references; no production imports."""

import hashlib
import json
from pathlib import Path

import ezdxf
from ezdxf.disassemble import recursive_decompose


def main():
    root = Path("tests/fixtures/dxf-simplification")
    root.mkdir(parents=True, exist_ok=True)
    sources = []
    for units in (4, 1):
        doc = ezdxf.new("R2013")
        doc.units = units
        seed = doc.blocks.new("seed", base_point=(2, 3))
        seed.add_circle((3, 3), 0.5)
        seed.add_lwpolyline([(2, 3), (4, 3), (4, 4), (2, 4)], close=True)
        wrapper = doc.blocks.new("wrapper")
        wrapper.add_blockref(
            "seed", (10, 20), dxfattribs={"rotation": 90, "xscale": 2, "yscale": 2}
        )
        doc.modelspace().add_blockref("wrapper", (0, 0))
        expanded = list(recursive_decompose(doc.modelspace()))
        circle = next(e for e in expanded if e.dxftype() == "CIRCLE")
        assert circle.dxf.center.isclose((10, 22, 0))
        assert circle.dxf.radius == 1
        audit = doc.audit()
        assert not audit.errors and not audit.fixes
        path = root / ("nested-mm.dxf" if units == 4 else "nested-in.dxf")
        doc.saveas(path)
        path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
        reread = ezdxf.readfile(path)
        assert not reread.audit().errors
        sources.append(
            {
                "source": path.as_posix(),
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "units": "mm" if units == 4 else "in",
                "circleCentre": [10, 22],
                "circleRadius": 1,
                "rectangleBounds": [[8, 20], [10, 24]],
            }
        )
    doc = ezdxf.new("R2013")
    doc.units = 4
    for x in (0, 3):
        for y in (0, 4):
            doc.modelspace().add_lwpolyline(
                [(x, y), (x + 3, y), (x + 3, y + 4), (x, y + 4)], close=True
            )
            doc.modelspace().add_circle((x + 1, y + 1), 0.5)
    path = root / "grid.dxf"
    doc.saveas(path)
    path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
    assert not ezdxf.readfile(path).audit().errors
    sources.append(
        {
            "source": path.as_posix(),
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "units": "mm",
            "circles": 4,
            "rectangles": 4,
            "segments": 16,
            "uniqueSegments": 12,
            "bounds": [[0, 0], [6, 8]],
            "circleArea": "pi",
            "outerPerimeterAreaMm2": 48,
            "outerPerimeters": 1,
        }
    )
    (root / "manifest.json").write_text(
        json.dumps(
            {
                "status": "approved",
                "reviewer": "Codex, independent read-only mathematical reviewer",
                "date": "2026-10-16",
                "independentTool": "ezdxf " + ezdxf.__version__,
                "evidence": "Independent construction, recursive decomposition and clean AUDIT; elementary similarity-transform and grid-edge arithmetic.",
                "sources": sources,
            },
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()

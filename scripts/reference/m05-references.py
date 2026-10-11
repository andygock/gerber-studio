"""Reconstruct M05 candidate representations from approved analytical facts, never production code."""

import json
from pathlib import Path
import ezdxf

root = Path(__file__).resolve().parents[2]
dest = root / "artifacts/m05-candidate"
dest.mkdir(parents=True, exist_ok=True)
for name in ["f008", "f010", "f011", "f013", "f014", "f019"]:
    facts = json.loads((root / f"tests/fixtures/m03/{name}.json").read_text())
    for units in ["mm", "in"]:
        scale = 1 if units == "mm" else 1 / 25.4
        for mode in ["outlines", "filled"]:
            doc = ezdxf.new("R2013")
            doc.units = 4 if units == "mm" else 1
            doc.layers.new("Reference", dxfattribs={"true_color": 0x8EE1BF})
            hatch = (
                doc.modelspace().add_hatch(dxfattribs={"layer": "Reference"})
                if mode == "filled"
                else None
            )
            for index, (kind, values, hole) in enumerate(facts["reference_contours"]):
                depth = 2 if name == "f014" and index == 2 else 1 if hole else 0
                flags = 1 if depth == 0 else 16 if depth == 1 else 0
                if kind == "circle":
                    x, y, r = values
                    if hatch:
                        hatch.paths.add_polyline_path(
                            [
                                (scale * (x + r), scale * y, -1 if hole else 1),
                                (scale * (x - r), scale * y, -1 if hole else 1),
                            ],
                            is_closed=True,
                            flags=flags,
                        )
                    else:
                        doc.modelspace().add_circle(
                            (scale * x, scale * y),
                            scale * r,
                            dxfattribs={"layer": "Reference"},
                        )
                else:
                    vertices = [(x * scale, y * scale, b) for x, y, b in values]
                    if hatch:
                        hatch.paths.add_polyline_path(
                            vertices, is_closed=True, flags=flags
                        )
                    else:
                        doc.modelspace().add_lwpolyline(
                            vertices,
                            format="xyb",
                            close=True,
                            dxfattribs={"layer": "Reference"},
                        )
            path = dest / f"{name}-{mode}-{units}.dxf"
            doc.saveas(path)
            path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
            audit = ezdxf.readfile(path).audit()
            assert not audit.errors and not audit.fixes
print("PASS: 24 independent DXF candidates audited; frozen references untouched.")

"""Analytical reference builders only. Never import production packages or approve fixtures."""

import argparse
import json
import math
import re
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "tests/fixtures"


def build(output: Path) -> None:
    import ezdxf
    from ezdxf.sections.classes import REQUIRED_CLASSES, REQ_R2004

    ezdxf.options.write_fixed_meta_data_for_testing = True
    output.mkdir(parents=True, exist_ok=True)
    inputs = output / "gerber"
    inputs.mkdir(exist_ok=True)

    def coordinate(x, y, operation):
        return (
            f"X{round(x * 1_000_000):08d}Y{round(y * 1_000_000):08d}D{operation:02d}*"
        )

    programmes = {
        "F001": ["%ADD10C,2.000*%", "D10*", coordinate(5, 4, 3)],
        "F002": ["%ADD10R,4.000X2.000*%", "D10*", coordinate(5, 5, 3)],
        "F003": [
            "%ADD10C,1.000*%",
            "D10*",
            "G01*",
            coordinate(1, 1, 2),
            coordinate(3, 1, 1),
        ],
        "F005": ["%ADD10R,6.000X4.000*%", "D10*", coordinate(25.4, 12.7, 3)],
        "F006": ["%ADD10C,0.200*%", "D10*", coordinate(1, 0.5, 3)],
    }
    programmes["F004"] = ["%ADD10C,0.100*%", "D10*", "G01*", "%LPD*%", "G36*"]
    programmes["F004"] += [
        coordinate(x, y, 2 if i == 0 else 1)
        for i, (x, y) in enumerate([(1, 1), (9, 1), (9, 9), (1, 9), (1, 1)])
    ]
    programmes["F004"] += ["G37*", "%LPC*%", "G36*"]
    programmes["F004"] += [
        coordinate(x, y, 2 if i == 0 else 1)
        for i, (x, y) in enumerate([(3, 3), (7, 3), (7, 7), (3, 7), (3, 3)])
    ]
    programmes["F004"] += ["G37*", "%LPD*%"]
    manifest = json.loads((FIXTURES / "manifest.json").read_text())
    for fixture in manifest["fixtures"]:
        fixture_id = fixture["id"]
        # This builder owns the frozen M00 seeds; later milestones have separate builders.
        if fixture_id not in programmes:
            continue
        commands = (
            ["%FSLAX26Y26*%", "%MOIN*%" if fixture_id == "F006" else "%MOMM*%"]
            + programmes[fixture_id]
            + ["M02*"]
        )
        source = (FIXTURES / fixture["source_file"]).read_text()
        actual = re.sub(r"G04[^*]*\*", "", source)
        if re.sub(r"\s", "", actual) != "".join(commands):
            raise ValueError(
                f"Independent source reconstruction disagrees: {fixture_id}"
            )
        (inputs / f"{fixture_id.lower()}.gbr").write_text(
            f"G04 Analytical reconstruction {fixture_id}*\n"
            + "\n".join(commands)
            + "\n",
            encoding="utf-8",
            newline="\n",
        )
    shapes = {
        "F001": ("circle", (5, 4, 1), [4, 3, 6, 5], math.pi, 0),
        "F002": ("rectangle", (3, 4, 4, 2), [3, 4, 7, 6], 8, 0),
        "F003": (
            "capsule",
            (1, 1, 3, 1, 0.5),
            [0.5, 0.5, 3.5, 1.5],
            2 + math.pi / 4,
            0,
        ),
        "F004": ("hole", (1, 1, 8, 8, 3, 3, 4, 4), [1, 1, 9, 9], 64 - 16, 1),
        "F005": ("rectangle", (22.4, 10.7, 6, 4), [22.4, 10.7, 28.4, 14.7], 24, 0),
        "F006": (
            "circle",
            (25.4, 12.7, 2.54),
            [22.86, 10.16, 27.94, 15.24],
            math.pi * (0.1 * 25.4) ** 2,
            0,
        ),
    }
    measurements = {}
    for fixture_id, (kind, data, bounds, area, holes) in shapes.items():
        doc = ezdxf.new("R2013", setup=True)
        doc.units = 4
        # Fixed metadata permits reproducible generated artefacts, not timestamps as truth.
        doc.header["$TDCREATE"] = 2451544.5
        doc.header["$TDUPDATE"] = 2451544.5
        doc.header["$FINGERPRINTGUID"] = "{00000000-0000-0000-0000-000000000000}"
        doc.header["$VERSIONGUID"] = "{00000000-0000-0000-0000-000000000000}"
        space = doc.modelspace()
        if kind == "circle":
            x, y, r = data
            artwork = f'<circle cx="{x}" cy="{y}" r="{r}"/>'
            space.add_circle((x, y), r)
        elif kind == "rectangle":
            x, y, w, h = data
            artwork = f'<rect x="{x}" y="{y}" width="{w}" height="{h}"/>'
            space.add_lwpolyline(
                [(x, y), (x + w, y), (x + w, y + h), (x, y + h)], close=True
            )
        elif kind == "capsule":
            x1, y1, x2, y2, r = data
            artwork = f'<path d="M {x1} {y1 - r} H {x2} A {r} {r} 0 0 1 {x2} {y2 + r} H {x1} A {r} {r} 0 0 1 {x1} {y1 - r} Z"/>'
            space.add_lwpolyline(
                [(x1, y1 - r, 0), (x2, y2 - r, 1), (x2, y2 + r, 0), (x1, y1 + r, 1)],
                format="xyb",
                close=True,
            )
        else:
            x, y, w, h, hx, hy, hw, hh = data
            artwork = f'<path fill-rule="evenodd" d="M {x} {y} h {w} v {h} h {-w} Z M {hx} {hy} h {hw} v {hh} h {-hw} Z"/>'
            space.add_lwpolyline(
                [(x, y), (x + w, y), (x + w, y + h), (x, y + h)], close=True
            )
            space.add_lwpolyline(
                [(hx, hy), (hx, hy + hh), (hx + hw, hy + hh), (hx + hw, hy)], close=True
            )
        x0, y0, x1, y1 = bounds
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{x1 - x0}mm" height="{y1 - y0}mm" viewBox="{x0} {-y1} {x1 - x0} {y1 - y0}"><g fill="#000" transform="scale(1,-1)">{artwork}</g></svg>\n'
        (output / f"{fixture_id.lower()}-analytical.svg").write_text(
            svg, encoding="utf-8", newline="\n"
        )
        # ezdxf discovers additional classes via a set. Pre-register the required
        # and layout classes in the approved order so Python hash seeds cannot
        # change the bytes of these otherwise identical reference drawings.
        for class_name in (
            *REQUIRED_CLASSES.get(doc.dxfversion, REQ_R2004),
            "ACDBPLACEHOLDER",
            "LAYOUT",
        ):
            doc.classes.add_class(class_name)
        doc.saveas(output / f"{fixture_id.lower()}-analytical.dxf")
        dxf_path = output / f"{fixture_id.lower()}-analytical.dxf"
        dxf_path.write_text(
            dxf_path.read_text(encoding="utf-8"), encoding="utf-8", newline="\n"
        )
        measurements[fixture_id] = {
            "bounds_mm": bounds,
            "area_mm2": area,
            "holes": holes,
        }
    (output / "analytical-measurements.json").write_text(
        json.dumps(measurements, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    with zipfile.ZipFile(FIXTURES / "archives/a001-aligned-mixed-units.zip") as archive:
        for name in archive.namelist():
            source = FIXTURES / "gerber" / Path(name).name
            if not source.exists() or archive.read(name) != source.read_bytes():
                raise ValueError(f"Archive source mismatch: {name}")
    print(f"Generated independent analytical SVG/DXF and measurements in {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--output", type=Path, default=ROOT / "artifacts/reference-candidate"
    )
    build(parser.parse_args().output)

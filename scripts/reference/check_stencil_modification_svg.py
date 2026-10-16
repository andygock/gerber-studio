"""Independent Inkscape raster comparison to unrelated approved DXF reference paths."""

import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path
import ezdxf
from ezdxf.path import make_path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
exe = Path("C:/Program Files/Inkscape/bin/inkscape.exe")
for shape in ["home", "crown", "v", "u"]:
    for variant in ["plain", "rounded"]:
        name = f"{shape}-{variant}"
        svg = ROOT / f"artifacts/stencil-modifications/{name}.svg"
        ref = (
            ROOT
            / f"tests/fixtures/stencil-modifications/{shape}{'-rounded' if variant == 'rounded' else ''}.dxf"
        )
        entity = list(ezdxf.readfile(ref).modelspace())[0]
        points = list(make_path(entity).flattening(0.00001))
        cx = (min(p.x for p in points) + max(p.x for p in points)) / 2
        cy = (min(p.y for p in points) + max(p.y for p in points)) / 2
        points = [type(p)((p.x - cx, p.y - cy, p.z)) for p in points]
        root = ET.parse(svg).getroot()
        x, y, w, h = map(float, root.attrib["viewBox"].split())
        assert (
            abs(float(root.attrib["width"][:-2]) - w) < 1e-9
            and abs(float(root.attrib["height"][:-2]) - h) < 1e-9
        )
        assert (
            abs(min(p.x for p in points) - x) < 0.001
            and abs(max(p.x for p in points) - (x + w)) < 0.001
        )
        assert (
            abs(max(p.y for p in points) + y) < 0.001
            and abs(min(p.y for p in points) + (y + h)) < 0.001
        )
        png = svg.with_suffix(".png")
        subprocess.run(
            [
                str(exe),
                str(svg),
                "--export-type=png",
                f"--export-filename={png}",
                "--export-dpi=2540",
            ],
            check=True,
            capture_output=True,
        )
        actual = (
            Image.open(png)
            .convert("RGBA")
            .getchannel("A")
            .point(lambda n: 255 if n >= 128 else 0)
        )
        expected = Image.new("L", actual.size, 0)
        ImageDraw.Draw(expected).polygon(
            [
                ((p.x - x) / w * actual.width, (-p.y - y) / h * actual.height)
                for p in points
            ],
            fill=255,
        )
        band = ImageChops.subtract(
            expected.filter(ImageFilter.MaxFilter(5)),
            expected.filter(ImageFilter.MinFilter(5)),
        )
        bad = ImageChops.subtract(ImageChops.difference(expected, actual), band)
        assert bad.getbbox() is None, (name, bad.getbbox())
print(
    "PASS: 8 independent SVG physical frames and Inkscape raster comparisons; 2-pixel boundary allowance at 100 px/mm"
)

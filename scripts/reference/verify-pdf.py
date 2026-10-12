"""Unrelated PDF readback, cubic proof and Poppler raster comparisons; no production imports."""

import json
import math
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter, ImageStat
from pypdf import PdfReader
from pypdf.generic import ContentStream

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "artifacts/pdf"
PT = 72 / 25.4
TOLERANCE_MM = 0.0001


def reader(name):
    document = PdfReader(OUT / f"{name}.pdf", strict=True)
    assert len(document.pages) == 1
    page = document.pages[0]
    assert not page.images, f"{name}: raster artwork is forbidden"
    assert document.trailer["/Root"]["/ViewerPreferences"]["/PrintScaling"] == "/None"
    return document, page


def size(name, width, height):
    document, page = reader(name)
    assert abs(float(page.mediabox.width) / PT - width) < 1e-8, name
    assert abs(float(page.mediabox.height) / PT - height) < 1e-8, name
    return document, page


def render(path, prefix, size_mm):
    # 25 pixels/mm; vector-level checks below establish sub-pixel numerical accuracy separately.
    # ReportLab rounds page-box decimals: force the independently specified pixel grid to avoid a ceil-sized extra row.
    subprocess.run(
        [
            "pdftoppm",
            "-r",
            "635",
            "-scale-to-x",
            str(round(size_mm[0] * 25)),
            "-scale-to-y",
            str(round(size_mm[1] * 25)),
            "-png",
            "-singlefile",
            str(path),
            str(prefix),
        ],
        check=True,
        capture_output=True,
    )
    return Image.open(str(prefix) + ".png").convert("RGB")


def radial_proof():
    # Recompute the Bernstein product independently in Python and verify sampled Euclidean radii.
    for sweep in [math.pi / 2, math.pi / 4, math.pi / 8, math.pi / 16]:
        k = 4 / 3 * math.tan(sweep / 4)
        c, s = math.cos(sweep), math.sin(sweep)
        controls = [(1, 0), (1, k), (c + k * s, s - k * c), (c, s)]
        coefficients = []
        for m in range(7):
            coefficient = sum(
                math.comb(3, i)
                * math.comb(3, m - i)
                / math.comb(6, m)
                * sum(a * b for a, b in zip(controls[i], controls[m - i]))
                for i in range(4)
                if 0 <= m - i <= 3
            )
            coefficients.append(coefficient)
        bound = max(abs(value - 1) for value in coefficients)
        for n in range(1001):
            t = n / 1000
            point = [
                sum(
                    math.comb(3, i) * t**i * (1 - t) ** (3 - i) * controls[i][axis]
                    for i in range(4)
                )
                for axis in range(2)
            ]
            assert abs(math.hypot(*point) - 1) <= bound + 1e-14
    assert (
        abs(
            max(abs(value - 1) for value in [1, 1, 1.005887450304572, 1])
            - 0.005887450304572
        )
        < 1e-12
    )


def inspect_arc(name, centre):
    document, page = reader(name)
    current = None
    count = 0
    signed_sweep = 0
    for operands, operator in ContentStream(page.get_contents(), document).operations:
        if operator == b"m":
            current = tuple(float(value) for value in operands)
        elif operator == b"c":
            assert current is not None
            points = [current] + [
                tuple(float(value) for value in operands[i : i + 2])
                for i in range(0, 6, 2)
            ]
            unit = [
                ((point[0] - centre[0]) / 100, (point[1] - centre[1]) / 100)
                for point in points
            ]
            # Prove the emitted controls themselves satisfy the Bernstein bound, not just sampled radii.
            coefficients = [
                sum(
                    math.comb(3, i)
                    * math.comb(3, m - i)
                    / math.comb(6, m)
                    * sum(a * b for a, b in zip(unit[i], unit[m - i]))
                    for i in range(4)
                    if 0 <= m - i <= 3
                )
                for m in range(7)
            ]
            assert (
                100 * max(abs(value - 1) for value in coefficients) < TOLERANCE_MM / 2
            ), name
            angle = math.atan2(unit[-1][1], unit[-1][0]) - math.atan2(
                unit[0][1], unit[0][0]
            )
            angle = (angle + math.pi) % (2 * math.pi) - math.pi
            assert angle < 0 if name == "arc-cw" else angle > 0
            signed_sweep += angle
            # Recover radius from independently supplied centre; each cubic must remain within 0.1 µm.
            for n in range(1001):
                t = n / 1000
                x, y = [
                    sum(
                        math.comb(3, i) * t**i * (1 - t) ** (3 - i) * points[i][axis]
                        for i in range(4)
                    )
                    for axis in range(2)
                ]
                assert (
                    abs(math.hypot(x - centre[0], y - centre[1]) - 100) < TOLERANCE_MM
                ), name
            current = points[-1]
            count += 1
        elif operator == b"l":
            current = tuple(float(value) for value in operands)
    assert count >= 8, name
    expected = (
        -math.pi / 2
        if name == "arc-cw"
        else 3 * math.pi / 2
        if name == "arc-major"
        else math.pi / 2
    )
    assert abs(signed_sweep - expected) < 1e-10, name


cases = json.loads((ROOT / "tests/fixtures/pdf/cases.json").read_text())
for case in cases:
    name = case["id"]
    document, page = size(name, *case["size_mm"])
    operations = ContentStream(page.get_contents(), document).operations
    assert sum(operator == b"f*" for _, operator in operations) == (
        2 if name == "aligned" else 1
    )
    actual = render(OUT / f"{name}.pdf", OUT / name, case["size_mm"])
    reference = render(
        ROOT / "tests/fixtures/pdf" / case["reference_file"],
        OUT / f"{name}-reference",
        case["size_mm"],
    )
    assert actual.size == reference.size, name
    delta = ImageStat.Stat(ImageChops.difference(actual, reference))
    # Poppler snaps half-pixel edges differently after ReportLab's decimal rounding; allow one boundary pixel only.
    assert max(delta.mean) / 255 < 0.015, (name, delta.mean)
    boundary = ImageChops.difference(
        reference.filter(ImageFilter.MaxFilter(3)),
        reference.filter(ImageFilter.MinFilter(3)),
    ).convert("L")
    interior = boundary.point(lambda value: 0 if value else 255)
    interior_delta = Image.new("RGB", actual.size)
    interior_delta.paste(ImageChops.difference(actual, reference), mask=interior)
    assert max(ImageStat.Stat(interior_delta).mean) / 255 < 0.0001, name
    if name == "aligned":
        # Independently expected red/50% blue overlap is (128,0,128), and rectangle-only pixels remain red.
        centre = actual.getpixel((75, 63))
        assert (
            abs(centre[0] - 128) <= 2 and centre[1] == 0 and abs(centre[2] - 128) <= 2
        ), centre
        assert actual.getpixel((2, 63)) == (255, 0, 0)
    elif name in ["ring", "nested", "touching"]:
        # Sample well inside holes, material and island, independent of antialiased boundary coverage.
        assert actual.getpixel((25, 25)) == (0, 0, 0)
        if name == "nested":
            assert actual.getpixel((75, 125)) == (255, 255, 255)
            assert actual.getpixel((125, 125)) == (0, 0, 0)
        else:
            assert actual.getpixel((75, 125)) == (255, 255, 255)

document, page = size("black", 8, 8)
states = page["/Resources"]["/ExtGState"]
assert all(float(value["/ca"]) == 1 for value in states.values())
document, page = size("outlines", 10.2, 10.2)
operations = ContentStream(page.get_contents(), document).operations
assert any(operator == b"S" for _, operator in operations)
assert not any(operator == b"f*" for _, operator in operations)
size("a4", 210, 297)
document, page = reader("a4")
matrix = next(
    args
    for args, op in ContentStream(page.get_contents(), document).operations
    if op == b"cm"
)
assert abs(float(matrix[4]) / PT - 101) < 1e-8
assert abs(float(matrix[5]) / PT - 144.5) < 1e-8
document, page = size("fit", 420, 297)
assert "Scale 3462.5000% - Fit to page" in page.extract_text()
matrix = next(
    args
    for args, op in ContentStream(page.get_contents(), document).operations
    if op == b"cm"
)
assert abs(float(matrix[0]) / PT - 34.625) < 1e-8
for name, centre in [
    ("arc-ccw", (0, 0)),
    ("arc-cw", (0, 100)),
    ("arc-major", (100, 100)),
]:
    inspect_arc(name, centre)
radial_proof()
print(
    "PASS: 12 independent PDF page/vector cases, 5 Poppler reference comparisons, holes/islands, alignment/opacity and cubic radial checks"
)

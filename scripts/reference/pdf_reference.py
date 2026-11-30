"""Independent mathematical PDF references; never import the converter or its outputs."""

import hashlib
import json
import math
from pathlib import Path

from pypdf import PdfReader
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[2]
# After approval, reruns construct candidates only; frozen references must never be replaced automatically.
DEST = ROOT / "artifacts/pdf-reference-candidate"
PT = 72 / 25.4


def construct():
    DEST.mkdir(parents=True, exist_ok=True)
    cases = [
        {"id": "ring", "size_mm": [8, 8], "area_mm2": 48, "holes": 1},
        {
            "id": "circle",
            "size_mm": [5.08, 5.08],
            "area_mm2": math.pi * 2.54**2,
            "holes": 0,
        },
        {"id": "aligned", "size_mm": [6, 5.08], "centre_mm": [3, 2.54]},
        {"id": "nested", "size_mm": [10, 10], "area_mm2": 68, "holes": 1},
        {"id": "touching", "size_mm": [8, 8], "area_mm2": 56, "holes": 2},
    ]
    for case in cases:
        name = DEST / f"{case['id']}-reference.pdf"
        width, height = case["size_mm"]
        pdf = canvas.Canvas(str(name), pagesize=(width * PT, height * PT), invariant=1)
        pdf.scale(PT, PT)
        pdf.setFillColorRGB(0, 0, 0)
        path = pdf.beginPath()
        if case["id"] == "ring":
            # F004: translate (1,1)-(9,9) to page origin; subtract its 4×4 central hole.
            path.rect(0, 0, 8, 8)
            path.rect(2, 2, 4, 4)
        elif case["id"] == "circle":
            # F006: independent inch-to-mm radius 0.1×25.4 = 2.54 mm.
            path.circle(2.54, 2.54, 2.54)
        elif case["id"] == "aligned":
            # A001: shared centre (25.4,12.7), combined lower bound (22.4,10.16).
            path.rect(0, 0.54, 6, 4)
            pdf.setFillColorRGB(1, 0, 0)
            pdf.drawPath(path, stroke=0, fill=1, fillMode=0)
            path = pdf.beginPath()
            path.circle(3, 2.54, 2.54)
            pdf.setFillColorRGB(0, 0, 1)
            pdf.setFillAlpha(0.5)
        elif case["id"] == "nested":
            # New independently authored square island: 100−36+4 = 68 mm².
            path.rect(0, 0, 10, 10)
            path.rect(2, 2, 6, 6)
            path.rect(4, 4, 2, 2)
        else:
            # Two 2×2 holes meet at a single vertex; even-odd interiors remain separate.
            path.rect(0, 0, 8, 8)
            path.rect(2, 2, 2, 2)
            path.rect(4, 4, 2, 2)
        pdf.drawPath(path, stroke=0, fill=1, fillMode=0)
        pdf.showPage()
        pdf.save()
        page = PdfReader(name).pages[0]
        assert abs(float(page.mediabox.width) / PT - width) < 0.00001
        assert abs(float(page.mediabox.height) / PT - height) < 0.00001
        case["reference_file"] = name.name
        case["sha256"] = hashlib.sha256(name.read_bytes()).hexdigest()
    (DEST / "cases.json").write_text(
        json.dumps(cases, indent=2) + "\n", encoding="utf-8"
    )
    print(
        "PASS: five unrelated ReportLab references and pypdf physical page-box readbacks"
    )


if __name__ == "__main__":
    construct()

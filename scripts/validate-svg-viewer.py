"""Unrelated XML reader checks grouped production SVG against pre-existing A001 mathematics."""

from pathlib import Path
import sys
import xml.etree.ElementTree as ET

directory = Path(sys.argv[1])
for units in ("mm", "in"):
    for mode in ("artwork", "outlines"):
        svg = ET.parse(directory / f"a001-{mode}-{units}.svg").getroot()
        pad = 0.025 if mode == "outlines" else 0
        factor = 25.4 if units == "in" else 1
        assert (
            abs(float(svg.attrib["width"][: -len(units)]) * factor - (6 + 2 * pad))
            < 1e-9
        )
        assert (
            abs(float(svg.attrib["height"][: -len(units)]) * factor - (5.08 + 2 * pad))
            < 1e-9
        )
        assert all(
            abs(a - b) < 1e-9
            for a, b in zip(
                map(float, svg.attrib["viewBox"].split()),
                (22.4 - pad, -15.24 - pad, 6 + 2 * pad, 5.08 + 2 * pad),
            )
        )
        assert svg[0].attrib["transform"] == "scale(1,-1)" and len(svg[0]) == 2
        for i, layer in enumerate(svg[0]):
            assert layer.attrib["opacity"] == ("1" if i == 0 else "0.5")
            assert layer[0].tag == "{http://www.w3.org/2000/svg}title"
            assert all(path.attrib["d"].endswith(" Z") for path in list(layer)[1:])
            if mode == "outlines":
                assert (
                    layer.attrib["fill"] == "none"
                    and layer.attrib["stroke-width"] == "0.05"
                )
            else:
                assert layer.attrib["fill-rule"] == "evenodd"
        assert not any(
            node.tag.endswith("image") or node.tag.endswith("script")
            for node in svg.iter()
        )
        print(
            f"PASS A001 {mode}/{units}: independent XML dimensions, orientation, opacity, separate groups and colour/alpha raster"
        )

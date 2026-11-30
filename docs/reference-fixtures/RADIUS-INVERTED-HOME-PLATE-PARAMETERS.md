# Adjustable Radius Inverted Home Plate — 2026-11-26

The default 20%–60%–20% face and 33% inset retain the earlier [four-arc](RADIUS-INVERTED-HOME-PLATE.md) and [three-arc](RADIUS-INVERTED-HOME-PLATE-THREE-ARCS.md) references. An asymmetric 25%–60%–15% face on a 2 mm tall pad gives face bands of 0.5, 1.2 and 0.3 mm and nominal shoulder radii of 0.25 and 0.15 mm. The nominal notch centre is Y = 0.1 mm.

For both variants on a 4 × 2 mm pad with 40% inset, the notch floor reaches X = 0.4 mm and its 0.6 mm radius curve is centred at (1, 0.1) mm. The lead-ins are 0.75 and 0.85 mm. Independent circular segments give an aperture area of `6.63 − 0.1375π` mm², or 6.198031010131 mm².

On a 2 × 2 mm pad at 28% inset, the floor reaches X = 0.44 mm. Four arcs retain the straight floor and use 0.2325 mm notch corners. Subtracting the rounded shoulder loss and notch area from 4 mm² gives 3.314718828837 mm². Three arcs use angled tangents of length 0.056 mm on both sides. The squared distances from the shoulder centres to the notch centre differ by `2 × 0.56 × (0.25 − 0.15)` mm². The resulting notch centre is (1.089722321429, 0.085) mm and its radius is 0.649722321429 mm. The three-arc aperture area is 3.425575385659 mm².

Codex checked the areas using standalone Python circular-segment arithmetic and verified both three-arc contours with an ezdxf 1.4.3 LWPOLYLINE construction, read-back and audit. No earlier fixture was edited.

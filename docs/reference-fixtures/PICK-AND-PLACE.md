# Pick and place alignment and radius selection

The synthetic centroid is R1 at (2, 3) mm with a 30° heading, with R2 at (4, 3) mm and a 0° heading. Moving R1 to (10, 20) adds (8, 17) to both points. Rotating 90° anticlockwise about R1 maps R2 to (10, 22) and changes the headings to 120° and 90°. Reflecting about the line through (10, 20) and (11, 21) exchanges the local X and Y offsets. R2 ends at (12, 20), with headings of 330° for R1 and 0° for R2.

Radius selection uses two independent material shapes. The rectangle spans X = 2 to 4 and Y = −1 to 1. A circle centred at (0, 0) contacts the rectangle at radius 2 mm. A circle centred at (0, 2.9) with radius 2 mm misses the rectangle even though the axis-aligned bounds overlap. The annulus is centred at (10, 0) with radii 1 and 2 mm. A search circle centred at (10, 0) with radius 0.9 mm stays inside the hole. A radius of 1 mm reaches material at the inner boundary.

Reviewed by Codex on 2026-11-26 before implementation. Standalone Python integer vector arithmetic checked translation, the quarter turn and diagonal reflection. Squared-distance arithmetic checked the rectangle corner miss and radial intervals checked the annulus. The test shapes are analytical and use no Gerber Studio output as expected results.

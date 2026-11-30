# Replace Shape reduction first — 2026-11-26

On a 4 × 2 mm rectangular pad, a 36% area reduction gives a linear scale of 4/5. The reduced span is 3.2 × 1.6 mm and area is 5.12 mm². A 75% by 50% rectangular replacement uses 2.4 × 0.8 mm of this span and gives 1.92 mm². A mixed width of 75% plus 0.5 mm gives 2.8 mm after reduction. A fixed nominal 2 mm circle uses diameter 1.6 mm and gives area 0.64π mm².

A 4 × 2 mm Home plate with nominal depth and mouth of 1 mm has reduced depth and mouth of 0.8 mm. Its shoulders remove two triangles totalling 0.32 mm², leaving 4.8 mm². Both Radius Inverted Home Plate variants use the reduced span. Their 4 × 2 mm default reference area of `6.976 − 0.14π` mm² becomes `0.64 × (6.976 − 0.14π)` mm².

For an unfitted library pattern, use a 4 × 2 mm rectangle centred at (5, 3) mm with a concentric 0.25 mm radius hole and an origin anchor at (4, 2) mm. The reduced pattern's centre stays 0.8 mm from the scaled anchor on each axis. The hole radius is 0.2 mm and the material area is `5.12 − 0.04π` mm². A fixed placement offset remains physical.

Codex checked the exact dimensions and areas with standalone Python fraction and circle arithmetic, and verified the rectangle and circle/hole dimensions through an ezdxf 1.4.3 build, read-back and audit. The earlier stencil shape references are unchanged.

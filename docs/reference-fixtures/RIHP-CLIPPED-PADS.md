# Clipped-corner pad reference

The screenshot supplied by Andy on 2026-11-27 shows paired convex pads with long orthogonal sides and faceted corners. Dimensions are unavailable in the image. The synthetic witness has a 4 by 5 mm envelope centred at the origin. Its upper-right corner follows (1.6, 2.5), (1.88, 2.38), (2, 2.1) mm. Reflect these vertices across both axes to complete the pad. Use a second pad 10 mm away, then repeat after a rigid rotation.

The two upper-right facets have normals proportional to (3, 7) and (7, 3). A rectangle scaled uniformly about the origin first reaches a facet at scale min(223/235, 203/215) = 203/215. The fitted envelope is 812/215 by 203/43 mm. Reflections give the same limit at the other corners. Rotating the pad preserves both dimensions and the fitted area. Any profile retained inside this rectangle also stays inside the pad.

For quarter-circle corners of radius 0.4 mm on the same envelope, the upper-right chord joins (1.6, 2.5) to (2, 2.1). Its inner half-plane is X + Y <= 4.1 mm, giving a conservative rectangle scale of 41/45. The outward arc contains the chord.

Codex checked the facet ratios and containment independently with Python fractions on 2026-11-27 before implementation.

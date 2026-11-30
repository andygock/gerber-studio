# Radius Inverted Home Plate with split pad sides

Use the synthetic 4 by 5 mm faceted pad from RIHP-CLIPPED-PADS.md. Divide each principal side into four equal collinear segments and leave the corner facets alone. Each segment is shorter than half the corresponding envelope span. Their combined straight runs still span 4.2 and 3.2 mm. Splitting a line changes no half-plane, so the fitted scale remains 203/215.

With a layer-level geometry tolerance of 0.01 mm, reserve that distance along the inward normal of each supporting line. The limiting upper-right facet has normal (7, 3), intercept 20.3 and envelope support 21.5. The scale becomes (20.3 - 0.01 sqrt(58)) / 21.5. The independent witness uses no private artwork. Codex verified the side lengths, half-plane and inset on 2026-11-27 with Python fractions and square roots before implementation.

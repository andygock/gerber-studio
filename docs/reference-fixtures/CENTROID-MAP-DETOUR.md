# Centroid leader around a blocking pad

A 120 × 200 px viewport with a centred 1 px/mm camera shows a board spanning
x = −60…60 mm and y = −120…40 mm. Only the upper rail fits. Its single
landing is at (60, 48) px. The centroid at (0, 0) mm projects to (60, 100) px.
A 16 × 12 mm pad centred on (0, 26) mm projects to [52, 68] × [68, 80] px.
With 2 px clearance, the direct leader crosses [50, 70] × [66, 82].

The label end is at (60, 36). A one-elbow witness follows (60, 100),
(36, 76), (60, 36). At y = 82 the first leg reaches x = 42 and moves
further left. At y = 66 the second leg reaches x = 42. Both legs stay
left of x = 50 throughout the padded rectangle's vertical span. Reflection
about x = 60 is equally valid. Any clear one-elbow path to this end is acceptable.

Reviewed by Codex on 27 November 2026 using independent interval arithmetic.

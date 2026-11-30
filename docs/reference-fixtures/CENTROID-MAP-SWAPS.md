# Centroid map leader swap reference

Use a 256 × 200 px viewport centred at (0, 0) with a scale of 1 px/mm. Artwork bounds X = −128 to 128 mm and Y = −120 to 40 mm project to x = 0 to 256 and y = 60 to 220. Only the upper rail is available. Its three elbows are (48, 48), (128, 48) and (208, 48).

R11, R13 and R12 project to (128, 70), (208, 80) and (224, 88), in that order. Greedy assignment uses slots x = 128, 208 and 48 respectively. R12 crosses R11 because its shaft goes from x = 48 at y = 48 to x = 144.8 at y = 70, straddling R11 at x = 128. Exchanging R11 and R12 gives x = 48, 208 and 128 respectively and removes all crossings.

Codex verified the projections and intersections with standalone Python rational arithmetic on 2026-11-27. No board sample or production router was used to establish the expected assignment.

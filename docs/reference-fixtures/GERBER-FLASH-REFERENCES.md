# Gerber flash reference points

Reviewed by Codex on 2026-12-01 using independent Python fractions and coordinate arithmetic.

- A 4 × 2 mm rectangle flashed at (10, 20) has bounds (8, 19) to (12, 21).
- An outline macro covering [1, 5] × [−1, 1] relative to a flash at (4, 5) has bounds (5, 4) to (9, 6) and centroid (7, 5). Reflection across X = 10 followed by translation (2, −3) takes the flash to (18, 2).
- A 6 × 4 mm rectangle centred at (3, 2), less a 2 × 2 mm hole centred at (4, 2), has area 20 mm² and centroid (2.8, 2). Its X first moment is 24 × 3 − 4 × 4 = 56 mm³.
- A triangle with vertices (20, 0), (26, 0) and (20, 3) has centroid (22, 1) by averaging its vertices.

Flash coordinates and occupied board coordinates are checked separately. The older independent Gerber reader can check straight outline macros. Analytic aperture blocks require a reader with block support.

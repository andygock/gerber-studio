# Centroid map PDF arrowhead sizing

Use a horizontal leader with centroid tip (100, 100) pt and an elbow at least 16 pt to its left. The original wing length is 8 pt, measured from the tip to each wing. Each wing is 0.33 radians from the shaft axis.

At 33%, the wings are 2.64 pt from the tip and their midpoint is (97.502448213085, 100) pt. At 60%, the wings are 4.8 pt from the tip and their midpoint is (95.458996751064, 100) pt. The shaft meets the wing midpoint. With no arrowhead it ends at exactly (100, 100) pt. For shafts shorter than 16 pt, apply the percentage to half the shaft length.

Codex independently checked lengths and wing midpoints with standalone Python fractions and trigonometry on 2026-11-27. The PDF tests apply these relationships to a fitted map and read back its vector operators.

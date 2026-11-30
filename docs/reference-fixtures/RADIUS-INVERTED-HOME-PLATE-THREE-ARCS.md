# Radius Inverted Home Plate, three arcs — 2026-11-26

Source: Andy’s freehand notch sketch, SHA-256 `73cc1cbf3c46f4605256c640db63c72cd6bff3cc882e3a9c2ae56265df598b68`, and the earlier [dimensioned profile](RADIUS-INVERTED-HOME-PLATE.md). The new profile has two convex circular shoulders and one continuous concave circular notch. The tangent lines joining the shoulders to the notch may incline on shallower pads. This fits the single arc at a 33% depth while retaining the rectangular footprint.

Independent construction uses the Pythagorean relation between the circle centres. With pad height `H`, shoulder radius `r`, notch depth `d`, and straight tangent length `L`, the difference between the centres has vertical component `B = H/2 − r`. If the sum of the shoulder and notch radii is `A`, the horizontal component is `A − d`. Thus `(A − d)² + B² = A² + L²`, so the notch radius is `(B² + d² − L²)/(2d) − r`. The common tangent is perpendicular to both radii at its endpoints. The shoulder radii at the rectangle's sides are perpendicular to those sides.

| Pad (mm) | Shoulder radius (mm) | Depth (mm) | Tangent length (mm) | Notch radius (mm) | Area (mm²) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4 × 2 | 0.2 | 1.32 | 0.52 | 0.6 | 6.536177028497429 |
| 2 × 2 | 0.2 | 0.66 | 0.066 | 0.611548484848485 | 3.321907245396631 |

On the 4 × 2 mm pad, the notch is a semicircle through (1.28, ±0.6) and (0.68, 0). On the square pad, the lower shoulder and notch meet the tangent at approximately (0.853030982931, −0.607158835179) and (0.789393398540, −0.589658610812), respectively, and the deepest point is (0.34, 0). Codex independently verified the arc count, tangent orthogonality, notch radius, depth and area using standalone Python, with ezdxf 1.4.3 construction, read-back and audit. The original four-arc reference remains approved.

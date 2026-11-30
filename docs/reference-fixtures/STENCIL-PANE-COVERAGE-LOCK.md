# Locked window-pane coverage

Independent reference approved by Codex on 2026-11-26 before implementation. A 4 × 2 mm rectangular opening has two rows and two columns. With inset I and bridge B, the unscaled pane area is (4 − 2I − B)(2 − 2I − B) mm² before subtracting any clipped hole.

| Case | Target coverage | Inset | Bridge | Cell size | Clipped area |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lock a mixed-unit inset of 0.05 mm + 2.5% of the 2 mm short side | 59.5% | 0.1 mm | 0.4 mm | 1.7 × 0.7 mm | 4.76 mm² |
| Lock bridge | 48% | 0.3 mm | 0.2 mm | 1.6 × 0.6 mm | 3.84 mm² |
| Lock zero inset with a 0.2 × 0.2 mm hole in the lower-left cell | 14300/199% | 0 mm | 0.4 mm | 1.8 × 0.8 mm | 5.72 mm² |

The holed case uses a lower-left origin. The hole spans (0.4, 0.3)–(0.6, 0.5) mm and is wholly inside the first pane. It reduces original area to 7.96 mm² and removes exactly 0.04 mm² from the grid. Hole topology is retained.

Standalone Python fractions verified the areas and coverage. Independently constructed DXF polylines passed ezdxf 1.4.3 write, read-back and audit. Shoelace area on the read-back vertices verified the individual pane and hole areas. The application did not generate the expectations.

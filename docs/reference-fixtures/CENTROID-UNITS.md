# Pick and place unit reference

Use a 100 × 60 mm board from (0, 0) to (100, 60), with placements at (25.4, 12.7) and (76.2, 50.8) mm. The placement spans are 50.8 × 38.1 mm. The international inch is exactly 25.4 mm and one mil is one thousandth of an inch.

| Input unit | R1 | U1 | Raw span |
| --- | --- | --- | --- |
| mm | (25.4, 12.7) | (76.2, 50.8) | 50.8 × 38.1 |
| in | (1, 0.5) | (3, 2) | 2 × 1.5 |
| mil | (1000, 500) | (3000, 2000) | 2000 × 1500 |
| µm | (25400, 12700) | (76200, 50800) | 50800 × 38100 |

Reading the inch rows as millimetres fits them within the board bounds but covers only 2% of its width and 2.5% of its height. Reading the mil rows as millimetres puts them outside the board and spans 20 times its width. After the appropriate conversion, both rows fit and cover around half of each axis. A single placement gives no span evidence. Translating the millimetre rows by (200, 200) preserves their span and requires alignment rather than a unit change.

If the millimetre rows are wrongly labelled as inches, their imported span will be 1290.32 × 967.74 mm. Dividing both axes by 25.4 restores the physical positions.

Codex checked the rows using Python's standard CSV reader and exact decimal arithmetic on 2026-11-27, before implementing the import changes.

Codex independently checked the micron case on 2026-11-27 using Python's CSV reader and exact decimal division by 1000. The raw micron span is 508 times the board width. The same calculation verifies that (24130, 11430) and (26670, 13970) µm fall at (24.13, 11.43) and (26.67, 13.97) mm inside the F005 artwork bounds.

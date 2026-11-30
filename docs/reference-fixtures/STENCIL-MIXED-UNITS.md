# Mixed stencil dimensions

Reviewed by Codex on 24 November 2026 before implementation. The reference is a centred 12 × 8 mm rectangle with 96 mm² opening area. The values below were independently checked with Python Decimal. An independent ezdxf 1.4.3 in-memory R2013 drawing of the six grid cells read back with millimetre units, six closed boundaries, no audit errors and 48 mm² signed shoelace area.

- Retaining 90% width and 75% height and adding +0.2 mm and −0.5 mm respectively gives 11 × 5.5 mm.
- A per-edge offset of −5% of the shorter side plus −0.1 mm is −0.5 mm. Both axes lose 1 mm, leaving 11 × 7 mm.
- A 36% area reduction gives a linear factor of 0.8. A further −1 mm on the shorter side gives a final isotropic factor of 0.675, or 8.1 × 5.4 mm.
- In a 3 × 2 advanced grid, a 5% web plus 0.4 mm horizontally or 0.6 mm vertically gives a 1 mm web on both axes. Edge margins are 5% + 0.4 mm horizontally and 2.5% + 0.3 mm vertically, giving 1 mm and 0.5 mm respectively. Each cell is 8/3 × 3 mm, for 48 mm² total and 50% original-opening coverage.
- A 2 × 2 boundary-inset pane grid with a 0.5 mm inset and 1 mm bridge leaves 10 × 6 mm total opening spans, or 60 mm² and 62.5% coverage. Both distances can be expressed relative to the 8 mm shorter side.
- A U shape of 75% width + 1 mm and 50% height + 1 mm is 10 × 5 mm. The notch is 20% of the finished width + 0.5 mm deep and 40% of the finished height + 0.5 mm wide. The resulting area is 50 − 2.5 × 2.5 = 43.75 mm². A translation of 10% of the original width + 0.3 mm and −12.5% of the original height + 0.5 mm gives bounds (−3.5, −3)–(6.5, 2).
- A 2 × 2 grid on a 4 × 2 mm opening with 5% webs and 0.1% edge margins leaves 3.792 × 1.896 mm of total opening spans. Adding 0.4 mm to the horizontal web reduces that span to 3.392 mm, changing coverage from 89.8704% to 80.3904%.

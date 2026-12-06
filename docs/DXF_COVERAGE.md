# 2D DXF coverage

The verified round trips use ASCII AC1027 (R2013) model-space drawings in millimetres or inches. The review retains the drawing origin and uses the selected units. When the header cannot identify millimetres or inches, choose units explicitly before previewing or importing.

| Variant | Import | Preview | Manufacturing conversion | Export | Fixture |
| --- | --- | --- | --- | --- | --- |
| Closed, zero-width `LWPOLYLINE` with straight edges or bulges, and `CIRCLE` | Layer and entity selection | Independent boundaries | Choose nested material or independent openings | Outlines and linework | [F014 outline](../tests/fixtures/m05/f014-outlines-mm.dxf), [bulged and circular outlines](../tests/fixtures/m05/f019-outlines-in.dxf) |
| Normal solid `HATCH` with closed polyline paths and optional bulges | Each entity defines its own material, including holes and islands | Filled paths per entity | Add as material or convert to Gerber. The outline interpretation has no effect on hatch parity. | Filled material | [Nested millimetres](../tests/fixtures/dxf-hatch/nested-mm.dxf), [nested inches](../tests/fixtures/dxf-hatch/nested-in.dxf), [F058 point contacts](../tests/fixtures/touching-holes/f058.gbr) |
| `LINE`, `ARC` and open zero-width `LWPOLYLINE` | Layer and entity selection | Independent linework | Gerber outline strokes at the selected width | Linework | [Offset quarter arc and line](../tests/unit/dxf-hatch.test.ts), [bulged linework](../tests/unit/dxf-blocks.test.ts) |
| Planar `INSERT` arrays of supported linework and outlines, with translation, rotation, uniform scale and reflection | Expanded with layer inheritance | Expanded entities | As for the expanded entity type | Expanded static geometry | [Mirrored array and arc regressions](../tests/unit/dxf-blocks.test.ts), [nested inch blocks](../tests/fixtures/dxf-simplification/nested-in.dxf) |

Hatch loops are validated individually. Disjoint and strictly nested loops retain analytic lines and bulges. Interacting loops use the shared odd-parity geometry resolver, which can approximate curved intersections. Patterned and gradient fills, alternate hatch styles, edge-list hatch paths and hatches inside blocks are outside this verified import scope. Selected unsupported hatches produce a layer-specific error.

The [fixture register](REFERENCE_FIXTURES.md#solid-dxf-hatch-import--2026-12-07) records expectations and provenance. `pnpm test:dxf` uses ezdxf to reopen exported outlines, filled hatches and linework. The [workflow tests](../tests/unit/dxf-hatch.test.ts) exercise the same import and preview jobs as the DXF review.

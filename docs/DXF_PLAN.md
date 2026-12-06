# Gerber Studio 2D DXF implementation plan

**Goal:** Import planar DXF drawings for PCB and stencil work, and export 2D DXF that a fabricator or CAD application can open at the correct physical size. Start with ASCII `AC1027`, the version Gerber Studio already exports.

The first milestone is a reliable round trip for Gerber Studio’s own **outline, filled-material and linework DXFs**. Once that works, broaden import to geometry commonly found in supplier drawings.

## 1. Make existing import and export agree

- Create a DXF coverage matrix with separate columns for import, preview, manufacturing conversion and export. Record the supported variants and link each to a fixture.
- Add import support for Gerber Studio’s solid `HATCH` exports, including holes and islands. Keep this separate from the existing interpretation of nested outlines. A hatch explicitly specifies material, while nested outlines can also be independent cut paths.
- Round-trip the current outline, filled-material and linework exports through the actual DXF import workflow. Check bounds, coordinates, layer assignments, arc direction, area and hole count in both millimetres and inches.

**Done when** Gerber Studio can re-import all three of its export modes and reproduce their intended geometry, with an independent DXF reader confirming the same result.

## 2. Broaden import for supplier drawings

- Extend the current reader to handle legacy 2D `POLYLINE` / `VERTEX` records, polyline widths, repeated block inserts and non-uniform planar transforms. Retain source layer and entity identity through block expansion so users can identify the original object in diagnostics.
- Resolve object coordinates, extrusion direction, elevation and insert transformations before checking whether an entity lies on the board plane. Report tilted or non-planar geometry rather than silently projecting it.
- Honour recognised drawing units and require confirmation when units are absent or ambiguous. Keep the original drawing origin so the DXF can register against existing Gerber layers.
- Add ellipses and splines. Retain their native form where the DXF output can represent it. When converting to manufacturing geometry, use a documented physical tolerance and report the approximation.

**Done when** independently checked fixtures cover mirrored and scaled blocks, legacy bulged polylines, curves, and a mixed drawing where the user can import valid planar geometry after reviewing the excluded entities.

## 3. Separate manufacturing geometry from drawing references

- Extend the existing DXF review to show which layers and entities will become material or linework. Show points, text and dimensions as references where they help identify tooling holes, alignment marks or board features.
- Keep patterned hatches as reference content unless the user explicitly chooses a supported conversion. Report unsupported entities by type and layer. If an unsupported entity is part of the selected manufacturing input, require the user to resolve it or explicitly exclude it before export.
- Keep preview, confirmation and cancellation in the existing import workflow. Publish artwork only after confirmation.

**Done when** a user can open an annotated supplier drawing, select the board or stencil geometry, and see exactly what will be included before adding it to the project.

## 4. Verify the manufacturing export profiles

| Export profile      | Contents                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| **Outlines**        | Closed boundaries for cutting or inspection, with circular geometry and bulges preserved where supported. |
| **Filled material** | Solid hatches with explicit exterior boundaries, holes and islands.                                       |
| **Linework**        | Independent lines, arcs, circles and polylines, with no inferred fill.                                    |

Validate each profile with the existing `pnpm test:dxf` and independent ezdxf read-back. Register fixtures with physical expectations and tolerances before changing geometry. Include cases for unit conversion, offset origins, mirrored arcs, transformed blocks and nested holes. Add binary DXF or older export versions as separate milestones when supplier samples establish a need.

**Scope boundary:** Paper space, plotting, 3D models, external asset rendering and general CAD editing stay outside this plan. The first implementation task is **solid `HATCH` import with holes and islands, backed by independent fixtures and round-trip checks through the current import workflow**.
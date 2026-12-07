# Import and simplify DXF

Drop one ASCII DXF onto the workspace, canvas or layers panel, choose it through the main artwork picker, or use **File → Import / simplify DXF…**. The open dialog also accepts a dropped replacement file. DXF opens a review without creating a Gerber layer or changing the board. Mixed DXF/artwork drops are refused before importing anything.

## Review a drawing

Recognised `$INSUNITS` length codes show a provisional preview at the drawing's physical size. Missing, unitless, unsupported or conflicting units require a manual choice and **Preview simplified DXF** before import or download. Source coordinates retain their origin in the board workspace.

Select layers, entity types and individual entities. Each selected item shows its manufacturing role, source type and available handle. The preview shows the resolved material, linework and reference marks. Points, text, dimensions and patterned hatch boundaries appear as references where their geometry is available. Exclude unsupported selected entities from the review before importing or downloading. A changed selection invalidates the earlier review.

Choose **Keep closed boundaries as linework** for independent cutting paths, including circles and closed polylines. A solid hatch or positive-width polyline still contributes material.

Closed ellipses, control-point splines and curved width profiles may be approximated for manufacturing. The review reports the material tolerance and Gerber recognition reports the 0.005 mm curve chord tolerance. Simplified DXF retains native ellipses and control-point splines, including supported planar affine transforms.

## Automatic Gerber recognition

The review automatically recognises shared apertures after units are available. **Import as Gerber** adds normal Gerber layers, retaining D-code inspection, source text, project save/open and one undoable transaction. Equal circles share a circular aperture; exact translated closed boundaries share outline macros (straight polygons) or aperture blocks (curved boundaries). Cyclic start vertices and reversed traversal are equivalent; arbitrary rotation, reflection and approximate shape fitting are not inferred. Recognition uses the 1 nm output grid, independently of the viewer matching tolerance. Singleton non-circular boundaries retain regions. Nested boundaries retain clear holes; explicit openings interpretation unions positive shapes.

**Separate enclosing rectangular frame as outline** defaults on. A candidate must be a closed straight axis-aligned four-corner rectangle, strictly enclose every other selected entity and accompany at least two other closed boundaries. This is a visible geometric rule, not proof of manufacturing intent; disable it to keep the rectangle in the material interpretation. Open lines/arcs/polylines also become separate outline artwork. **Outline line width (mm)** defaults to 0.05 mm; it defines the physical drawn stroke, not cutter compensation. Units and source placement are preserved. Missing units require an explicit preview before recognition/import/download.

**Download Gerber ZIP** saves the recognised sources directly, including outline D01 draws. Normal subsequent artwork exports derive from current geometry: shared circles/boundaries remain flashes where recognised, while an edited/resolved outline can export as filled regions. Original DXF authoring metadata is not retained. Selected unsupported, touching or ambiguous nested material fails explicitly and leaves ordinary static DXF export available. Gerber layers must all interpret successfully before either layer enters the board. Changes and cancellation cannot publish an earlier review.

The [synthetic cases and reader checks](DXF_GERBER_REFERENCE.md) cover shared apertures and curved boundaries. Older readers may lack aperture-block support. Straight repeated polygons use outline macros for wider compatibility.

Normal solid HATCH entities with closed polyline paths appear filled in the preview. Each hatch contributes its own material, holes and islands to **Add material as new layer** and **Import as Gerber**, independently of the outline interpretation. Automatic rectangular-frame separation applies to selections made entirely of independent boundary and line entities. Simplified DXF downloads require a linework-only selection. To export imported hatches, use the **Filled material** DXF mode from the workspace.

Default output retains independent circles, arcs, lines, polylines, ellipses and splines, including separate closed shapes with shared edges. **Unique cutting edges** splits zero-width polylines into analytic edges and removes exact coincident copies within each layer. It never snaps nearby endpoints, bridges gaps or merges partial overlaps. Output is static R2013 DXF. Layer visibility, colours, line styles and editing metadata are normalised.

**Outside perimeter of selected polylines** unions selected closed straight polylines separately per layer and retains exterior boundaries only. Other selected primitive types remain separate. This deliberately removes internal divisions/holes and uses the displayed shared Boolean coordinate grid. Curved/open polylines are refused for this option.

**Add circles as openings** explicitly imports selected CIRCLE instances as positive openings, omitting enclosing outlines. It respects the chosen layers and individual source selection.

**Add material as new layer** uses the explicit boundary interpretation. **Nested boundaries** retains historical material/hole nesting and rejects crossing/touching boundaries. **Selected shapes are openings** unions independent closed shapes as positive material. Choose only CIRCLE entities when enclosing outlines are construction geometry. Shared-boundary errors explain how to choose positive openings or the circles-only action; they do not prevent static linework download. Lines, arcs and open polylines can be exported as linework, but cannot alone be imported as filled openings.

Replacement and aperture-library DXF imports expose the same boundary controls. Project adjustment retains choices; older recipes retain strict nesting. Capability admission prevents older applications from silently adjusting unsupported interpretation. Canonical material/library snapshots use existing geometry, undo and exports.

Supported blocks use base offsets, translation, rotation, planar scaling and reflection, layer-0 inheritance and bounded row/column INSERT repetition. Geometry is checked in world coordinates after placement. Stored geometry is authoritative and the original layer and handle are available for review. See the [2D DXF coverage matrix](DXF_COVERAGE.md) for the supported affine, polyline and hatch variants.

Gerber Studio artwork DXFs mark exported material entities with registered application data. When reopening a marked outline layer or filled HATCH, the reader preserves separate contours that meet along a separating axis. It still checks each boundary and derives containment from the actual drawing geometry.

The DXF review and writers share a 39,000,000-byte file limit, a 10,000 model-space entity limit and a 1,200,000 expanded coordinate record limit. Each HATCH can contain up to 1,199,999 boundary vertices and uses one additional coordinate record for its elevation. Block expansion supports up to 2,000 definitions, depth 32 and one million expansion steps. Geometry checks use spatial queries and a separate limit of two million validation steps. The review reports excluded paper-space entities and retains model-space artwork. Dedicated Workers support cancellation. Changed controls invalidate stale previews and downloads. The dialog is session-local and adds resolved material to the workspace. Files use standard inputs and Blob downloads.

Independent synthetic references/readback verify dimensions, transforms, edge counts, units, closure and clean ezdxf AUDIT. Acceptance in a particular receiving CAD application needs testing in that application.

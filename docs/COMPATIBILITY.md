# Compatibility and limits

See the [Gerber coverage matrix](SPEC_COVERAGE.md) for feature-level support and the [fixture register](REFERENCE_FIXTURES.md) for evidence. The recorded interoperability results cover the stated inputs, tool versions and tolerances.

| Format | Verified scope and limits |
| --- | --- |
| Gerber | Modern and documented legacy commands, with explicit diagnostics for unsupported geometry. Unbounded negative images need a configured physical frame. Historical RS-274-D sources can require an external units, coordinate format and aperture definition. |
| SVG | Physical dimensions, material coverage and hole topology on reference cases, including independent comparison with Firefox and Inkscape. See the bounded input and export rules in [vector interchange](VECTOR_INTERCHANGE.md). |
| DXF | R2013, model-space outlines and HATCH, and mm/in units are checked with independent ezdxf read-back. HATCH and unit interpretation vary by CAD importer. |
| PDF | Local vector output supports actual-size and explicitly fitted pages. Use actual size and disable scaling in the print dialogue when physical dimensions matter. |
| ZIP | ZIP32 archives with bounds on member count, sizes and declared expansion ratio. Nested ZIPs, encryption, symlinks and ZIP64 are rejected. |
| Browser storage | Standard file input and drop for opening files and standard downloads for saving. The native file picker and downloads have no Firefox interoperability claim from the release checks. |

The application defaults to 32 retained layer rows, 1 MB per Gerber source, 12 MB per standalone board SVG, 8 MB total per ordinary import batch and 128 ZIP directory entries. A batch containing a loose SVG can use up to 12 MB. Larger or more complex files can also hit independent parser, ZIP transport and geometry budgets. See [configuration](GERBER_CONFIGURATION.md) for the full settings and when they apply.

Geometry uses millimetres internally. Circular geometry is retained where representable and operations that require polygonisation use bounded tolerances. Exported artwork contours describe resolved material. Tool compensation and machine toolpaths are outside the scope of these exports.

Run the public verification described in [contributing](../CONTRIBUTING.md). [Third-party notices](../THIRD_PARTY_NOTICES.md) cover dependency metadata and fixture provenance.

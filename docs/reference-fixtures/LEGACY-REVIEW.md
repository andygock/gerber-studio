# Independent legacy reference review

Codex approved L001–L026 on 2026-10-11 after primary-spec derivation, unrelated ezdxf area/audit readbacks, gerbv2.13 sources/flat equivalents and inspection of tests/fixtures/legacy/review-sheet.png. Read-only legacy_reference_review independently checked L001/L007–L011/L015–L019/L026; no production-generated expectation was used. Every file and review is frozen in the manifest.

The generated mathematical SVGs are the black columns; external Gerbv renders are blue. Clear regions appear black in Gerbv because its default background is black. Several border-zero Gerbv SVG viewports clip rounded extents and are unsuitable numerical oracles. Analytical dimensions and ezdxf boundaries, rather than screenshot edges, establish measurements.

MI/SF coordinate-only semantics conflict with original Gerbv transforms; fixed rectangle/ellipse sweeps, moire, negative planes, headerless context and invalid aliases use independently derived flat expansions. Quarantined originals are listed in review.json. Ellipse flat expansions have <0.000002 mm centreline/boundary error, independently selected before implementation. L026 is resolved by Ucamco G74 zero-degree rule and page13 zero-length D01 aperture image.

No previous approved fixture has changed. The generator now refuses overwriting registered legacy references. New findings require a documented independent revision; production test failures cannot rebaseline them.

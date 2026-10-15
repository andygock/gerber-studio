# Aperture library format v1

The `.gsaplib` file is a bounded ZIP with exactly `manifest.json` and `records.json`, both UTF-8 JSON. It is independent of IndexedDB and application versions. Implementations must reject unknown required capabilities or incompatible major versions before changing local data. There is no older released library format to migrate yet.

The manifest identifies `gerber-studio-aperture-library`, major 1/minor 0, units `mm`, axis `Y-up`, required capabilities `local-mm-contours-v1` and `geometry-rules-v1`, and `members.records.json` (the SHA-256 of the exact uncompressed records bytes). Hashes detect corruption, not authenticity.

Records conform to the documented TypeScript interfaces in `apps/web/library/model.ts`, with runtime admission in `validateLibrary`. Root fields: library `id`, non-negative integer `generation`, `exportedGeneration` (-1 if never exported), `entries`, `rules`, and optional data in `extensions`. Unknown compatible extension data survives resaving. UUIDs identify entries, immutable revisions and rules. Each entry lists revisions and a `current` revision ID. Rules reference an entry and exact revision ID; all references must resolve.

Revision fields: `id`, `name` (1–160 characters), `notes` (up to 10,000), `tags` (up to 30, each up to 80), ISO-compatible `created`, `geometry`, `anchor` (`x`, `y` in mm), and optional source `format` (`gbr`, `dxf`, `svg`) and `filename`. No entire source board is captured implicitly.

Geometry uses JSON finite double-precision numbers, millimetres and Y-up coordinates. `contours` are circles (`kind`, `centre`, positive `radius`, nesting `depth`) or closed paths (`kind`, `vertices` triples `[x,y,bulge]`, `depth`). Bulge is tan(signed sweep/4) for the following edge; zero denotes a straight edge. `contourParents`, where present, explicitly records topology ownership. Even depths add material; odd depths subtract holes. Summaries (`boundsMm`, `areaMm2`, `holes`, `components`) must agree with contours. `shapes`, `toleranceMm`, `approximated` and supported geometry fields follow the shared canonical geometry contract; source-operation provenance is excluded. Anchors are independent physical points and need not lie within material.

Geometry rules contain `id`, `name`, `notes`, `entryId`, `revisionId`, source geometry and positive `toleranceMm` (maximum 10). Their matching scope is translation/rotation under the existing bounded matcher, without automatic reflection or scaling.

Limits: 32 MB compressed, 64 MB expanded, 60 MB/member, eight ZIP directory entries, 1,000 shapes, 5,000 total revisions and 1,000 rules, plus existing geometry admission limits. Unsafe paths, prototype keys, invalid numeric values, missing dependencies and checksum mismatches fail. Imports are validated completely before a single transactional publication. Future versions must add explicit migration fixtures instead of guessing at new geometry semantics.

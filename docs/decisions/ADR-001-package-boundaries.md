# ADR 001: Keep syntax and reference tooling independent

Date: 2026-10-11. Status: accepted for M00.

`@gerber-studio/gerber-parser` exports readonly syntax contracts and ESM/declarations. It has no runtime dependencies and no DOM/Node type libraries. It does not implement parsing in M00. The interpreter will consume its public package API; geometry, renderer and exporters are deferred until their milestones need runtime implementations.

`@gerber-studio/shared` defines generic BoardDocument/BoardLayer contracts; geometry remains a type parameter. Source units are per layer; all physical bounds use millimetres and preserve absolute coordinates. Visibility, opacity and stacking cannot translate a layer. Browser File decoding belongs to `apps/web/import/contracts.ts`.

Reference tools live under `scripts/reference` and may use Node, Python, Tracespace and ezdxf. They must never import production packages. Generators write candidates under ignored `artifacts/`; recording new references/hashes requires an explicit maintenance action. Verification never approves or regenerates truth.

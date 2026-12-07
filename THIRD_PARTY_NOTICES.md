# Third-party notices

The [MIT licence](LICENSE) covers the Gerber Studio source. Dependencies retain their own licences and copyright notices. The source repository includes dependency declarations and a lockfile. Installed dependency packages carry their notices. Preserve the applicable notices when redistributing dependency code or a built deployment.

See [the dependency licence inventory](docs/dependency-licences.json) for metadata reported by pnpm for the installed workspace. Platform-specific optional dependencies can differ. Clipper's BSL-1.0 declaration refers to the Boost Software License 1.0. The dependency distribution also carries its embedded JSBN notice.

The browser's bundled SVG WebAssembly module includes Rust dependencies listed in [its Cargo lockfile](tools/svg-wasm/Cargo.lock). The [Rust dependency licences](tools/svg-wasm/THIRD_PARTY_LICENSES.txt) include the applicable copyright notices.

SVG text import bundles the unmodified DejaVu Sans 2.37 regular, bold, oblique and bold-oblique TrueType faces. Their embedded [DejaVu licence and copyright notices](apps/web/artwork/svg-fonts/LICENSE-DejaVu.txt) accompany the fonts.

Project-authored fixture programmes and containers are provided under CC0. The [fixture register](docs/REFERENCE_FIXTURES.md) records the independent geometry, renderer and reviewer provenance. Official Ucamco source files are acquired separately and are excluded from Git. Any included generated reference evidence is identified in the fixture manifest.

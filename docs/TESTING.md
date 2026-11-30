# Testing Gerber Studio

See [contributing](../CONTRIBUTING.md) for the public check commands and Python prerequisites.

- Unit tests cover format handling, geometry, exporter behaviour, worker messages and simulated UI flows.
- The reference manifest check reads frozen files, verifies registered SHA-256 hashes and checks approval metadata.
- Independent SVG and DXF checks read back representative converter output and compare its physical bounds and topology with analytical expectations.
- The parser package check builds a consumer from the package tarball and exercises Node ESM, strict declarations and a browser-targeted bundle.

See [reference fixtures](REFERENCE_FIXTURES.md) for the origin, tolerances and review of expected geometry. Add new fixtures from independent calculations or tools so the converter's output never establishes its own expected result.

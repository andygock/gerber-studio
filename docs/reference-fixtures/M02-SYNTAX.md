# M02 syntax expectations

The table `tests/fixtures/syntax/m02-states.json` was written before M02 production changes. Coordinates are specified by decimal arithmetic on the raw integers and the independently stated format: leading omission pads left, trailing omission pads right, decimal places divide by 10^n, inch values multiply by the exact factor 25.4, omitted absolute axes retain position and omitted incremental axes add zero. Aperture rows follow the standard AD syntax in the locally acquired Ucamco specification and PEG.

These are draft specification-derived regression cases, not newly approved physical goldens. Geometry release truth remains the approved F001–F003/F005/F006/A001 fixtures. No approval is inferred from test success. O/P/hole/macro syntax is tested, but geometry remains blocked pending independent fixtures and its later milestone. The archived PEG is labelled 2022.02 and requires five fractional digits; the governing 2026.05 PDF requires six. Other widths, trailing suppression and incremental notation are explicitly labelled legacy compatibility cases.

M02 verifies typed commands, exact lexemes, spans, numeric/modal transitions, malformed syntax, package portability and isolation. It does not claim complete official-corpus compliance or advanced geometry support.

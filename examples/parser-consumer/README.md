# Standalone consumer — planned M01/M02

This directory reserves the independently installed parser consumer. M00 has types only; there is no usable syntax parser to demonstrate yet. `pnpm test:parser-package` exits 2 with NOT_IMPLEMENTED.

M01 adds a Node ESM consumer importing `parseGerber` by package name from a packed tarball. M02 verifies declarations and browser bundling in a temporary project without workspace source imports. Do not substitute a workspace import for this acceptance check.

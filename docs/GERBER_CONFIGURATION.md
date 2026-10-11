# Gerber compatibility configuration

Edit `gerber.config.json` at the repository root, then rebuild/restart the app. The direct importer and Gerber Worker bundle the same file. This configuration is local; files are not uploaded.

```json
{
  "allowMacroVariableReassignment": true,
  "negativeImageBoundsMm": null,
  "standardGerber": null
}
```

Macro-variable reassignment is allowed by default. Each assignment evaluates its right-hand side using the previous values, then replaces the variable. Reassignment produces a warning with the source span. Set `allowMacroVariableReassignment` to `false` to reject it. This includes modifier variables and local variables previously assigned in the macro.

The standalone interpreter accepts the same typed per-call options; it does not read files or depend on the app. The standalone syntax parser has a separate `allowLegacySyntax: false` option for modern-only consumers. Unknown geometry-changing commands remain errors.

`negativeImageBoundsMm` and `standardGerber` are reserved explicit-context options for the active legacy follow-up. Their geometry semantics are not implemented at the configuration checkpoint. Image transforms and negative images still fail explicitly; see `docs/LEGACY_IMPLEMENTATION_LEDGER.md` for current support and recovery steps.

# CSS architecture and styling requirements

**Status:** Binding project requirement from v1.3. Read with `AGENTS.md` and the active milestone plan.

For workflow, information architecture and friction reduction, see [UX design notes](UX_DESIGN.md).

## Mandatory rules

- Use **CSS Modules** (`*.module.css`) for all app component, page, layout and interactive state styling. Use locally scoped semantic class names, not Tailwind utilities or CSS-in-JS.
- Do **not** install, configure or import Tailwind CSS, `@tailwindcss/*`, Tailwind plugins or any CSS utility-class framework. Do not use `@tailwind`, `@apply`, or utility-class conventions.
- Keep a small `apps/web/app/globals.css` **only** for design tokens, reset/base document rules, accessible defaults and standard typography. No feature-specific class selectors or app component styling there.
- Define shared design tokens as CSS custom properties in `:root`, e.g. `--colour-background`, `--colour-foreground`, `--colour-border`, `--colour-accent`, `--spacing-1`, `--spacing-2`, `--radius-sm`, `--font-ui`, `--z-dialog`, and `--viewer-toolbar-height`. Override tokens using attribute selectors such as `[data-theme="dark"]` for themes if needed. Use `var(...)` in modules.
- Put component-specific constants in the owning module. Only promote values to globals when genuinely reused.
- Import `globals.css` once in root layout; import component `*.module.css` alongside the component. Prefer `className={styles.viewer}` and composition through existing CSS selectors. Use `clsx` or explicit class joins only when necessary for variants.
- For drag/drop and layer controls, style `:focus-visible`, `:disabled`, hover, selected, loading, and drag-active states in CSS Modules. Use data attributes (`data-dragging`, `data-selected`) or named module classes for state; no inline style objects except genuinely dynamic values such as per-layer colours/opacity, canvas dimensions or user-configured numeric transforms. Use CSS custom properties on a component wrapper for those dynamic values.
- Ensure compact desktop layout, keyboard focus, dark/light themes if introduced, contrast, reduced-motion support and scroll behaviour for the canvas viewer and layer sidebar.
- CSS Modules never belong inside `packages/gerber-parser`, `packages/geometry`, `packages/exporter-svg`, or `packages/exporter-dxf`; keep core packages UI-free.

## Suggested file arrangement

```text
apps/web/
  app/
    globals.css             # :root design tokens + reset/base only
    layout.tsx
    page.module.css
  components/
    viewer/
      GerberViewer.tsx
      GerberViewer.module.css
      ViewerToolbar.tsx
      ViewerToolbar.module.css
    layers/
      LayersPanel.tsx
      LayersPanel.module.css
    import/
      FileDropzone.tsx
      FileDropzone.module.css
    export/
      ExportPanel.tsx
      ExportPanel.module.css
```

## Verification and acceptance

1. M00: Bootstrap without Tailwind dependencies/config. Install and verify CSS Modules and global tokens; document design token conventions.
2. M01: Dropzone, dropped-state affordances, layer sidebar and preview shell use CSS Modules; drag/drop keyboard fallback and focus styles are accessible.
3. M04: Zoom toolbar, canvas viewport, inspection panels and layer controls are styled via CSS Modules, with compact desktop layout, panel scrolling and reduced-motion behaviour.
4. M08: Validate absence of Tailwind dependencies, config files, `@tailwind`/`@apply` directives and utility-class styling. Run production build and Playwright visual/interaction tests on desktop viewports only when explicitly requested under the browser-testing policy.
5. Where feasible, add a lint/script gate (`pnpm check:styles`) checking prohibited Tailwind dependencies, directives and config. The check must not reject legitimate inline CSS custom properties used for runtime data.

## Change management

A new global token needs a descriptive name, rationale, initial value and verification under representative themes. Use 13 px base typography, 4/8/12/16 px spacing tokens and a 3 px small-radius token for compact controls. Review lint/styles, typecheck and production output after layout/token changes; necessary local milestone screenshot/interaction checks have Andy’s standing authorisation and use the in-app browser.

## UI/UX Design Requirements

Avoid the generic, AI-generated aesthetic commonly found in modern web apps. Prioritise function over form, clarity over decoration, and usability over visual spectacle. Do not add marketing copy, promotional language, slogans, taglines, buzzwords, unnecessary descriptions, oversized hero sections, exaggerated headings, decorative cards, gradient backgrounds, excessive whitespace, or filler content. Every element must serve a clear, practical purpose. Use concise, direct language with meaningful labels and no unnecessary text. Design interfaces that are information-dense where appropriate, with sensible spacing, restrained typography, clear visual hierarchy, and efficient use of screen space. Avoid the stereotypical SaaS landing-page aesthetic, excessive rounded corners, unnecessary shadows, gratuitous animations, and decorative UI elements that contribute nothing to usability. Do not invent features, metrics, testimonials, statistics, or placeholder sections just to fill space. Prefer established interface patterns, straightforward navigation, compact layouts, and intuitive interactions. Make the application feel like a serious, purpose-built tool designed for people who actually use it, not a marketing website, design portfolio, or AI-generated concept. Every design decision should improve usability, readability, accessibility, or efficiency. If an element does not provide meaningful value, remove it.

Gerber Studio is desktop-only, with a minimum workspace of 1200 × 640 CSS pixels. Use the full viewport, compact typography and spacing, dense operational panels and maximum useful preview area. Preserve that workspace through overflow on smaller viewports; do not add mobile layouts or small-screen acceptance targets. Retain keyboard accessibility, contrast, reduced-motion support and independent panel scrolling. The agent runs and reviews checks; routine testing does not require user review. The agent may approve reference fixtures after separate independent mathematical and unrelated-tool checks, recording evidence without routine user confirmation.

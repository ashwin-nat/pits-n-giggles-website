Entry points for the TypeScript reference (starlight-typedoc in `astro.config.mjs`). Each re-exports one
of the package's import paths, so TypeDoc names its module after that path rather than after the file in
`dist/`. The types themselves come from the pinned `@pits_n_giggles/pngt` in `node_modules`.

The sidebar doesn't show the modules: `astro.config.mjs` lists both import paths' names together, by
kind, and `plugin.mjs` badges what only `/node` has. `plugin.mjs` also fails the build if the package
changes in a way that sidebar would miss: an export of a kind it doesn't list (a constant, say), a class
that isn't an error, or `/node` adding more than functions. It also fails on a `{@link}` in the package's
comments that names nothing in it, and gathers a comment's `@throws` tags into one "Throws" list.

Entry points for the TypeScript reference (starlight-typedoc in `astro.config.mjs`). Each re-exports one
of the package's import paths, so TypeDoc names its module after that path rather than after the file in
`dist/`. The types themselves come from the pinned `@pits_n_giggles/pngt` in `node_modules`.

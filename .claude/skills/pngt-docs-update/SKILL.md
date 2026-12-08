---
name: pngt-docs-update
description: Update the pngt docs at /docs/pngt/ for a new release of the pngt readers (pngt on PyPI, @pits_n_giggles/pngt on npm). Use when the user says the library or its API changed, a new pngt version is out, or asks to sync or update the pngt docs.
---

# Update the pngt docs for a new release

The docs at `/docs/pngt/` have three parts:

- **Generated, committed:** the Python reference (`src/content/docs/docs/pngt/reference/python/`), the
  format pages (`spec.mdx`, `sensors.mdx`, `format-changelog.mdx`) and `src/data/pngt-docs.json`. All of
  them come from `npm run docs:sync`.
- **Generated at build, gitignored:** the TypeScript reference
  (`reference/typescript/@pits_n_giggles/pngt/`). starlight-typedoc builds it from the npm package pinned
  in `package.json`.
- **Hand-written:** the Guide pages `index.mdx`, `getting-started.mdx`, `concepts.mdx` and
  `examples.mdx`. Nothing generates them, so an API change means rewriting them.

The app repo, with the libraries, sample files and plans, is at
`C:\Users\ashwi\Documents\f1-telemetry\pits-n-giggles`.

## Ground rules

- Work on the current branch. Don't create a branch, push or deploy a preview, and don't commit, unless
  the user asks.
- The user runs `npm run dev` on http://localhost:4321. Astro allows one dev server per project, so don't
  start another. Check rendered pages with `curl -m 10` against 4321, or build and inspect `dist/`. Never
  open a browser.
- The repo stores LF with `core.autocrlf=true`. Before a scripted replacement, run `sed -i 's/\r$//'`
  on the file. Prefer the Edit tool to string surgery in node or python heredocs.

## 1. Find out what changed

Get the two versions from the user, or from the newest tags: `pngt-py-vX.Y.Z` and `pngt-js-vX.Y.Z` in
the app repo. Then read, at those tags:

```sh
git -C <app repo> show pngt-py-v<py>:lib/pngt/package/CHANGELOG.md
git -C <app repo> show pngt-js-v<js>:lib-ts/pngt/CHANGELOG.md
git -C <app repo> show pngt-py-v<py>:lib/pngt/package/README.md
git -C <app repo> show pngt-js-v<js>:lib-ts/pngt/README.md
```

The changelogs' "Breaking" tables map each old name to its new one. Use them as the checklist for the
Guide pages.

## 2. Sync

```sh
npm run docs:sync -- --py <py> --js <js>
```

This command:

- checks that both versions are published;
- copies the format docs from the newer tag;
- rewrites the Python reference with griffe, in a temporary venv;
- pins the npm package;
- writes `pngt-docs.json`.

It needs Python 3.11 or later on PATH. It takes a minute or two, so run it in the background.

It fails in two cases:

- The Python reference has a group folder (`functions/`, `classes/`, `constants/`, `exceptions/`) that
  the sidebar in `astro.config.mjs` has no `referenceGroup` for. Add the group and run it again.
- A docstring names a member that doesn't exist, such as `` `PngtFile.read_lap()` ``. That's a library
  bug: tell the user. The docstring format is in the app repo's
  `plans/pngt-libraries/docstring-format.md`.

## 3. Build, and fix the sidebar

```sh
npm run build
```

The build regenerates the TypeScript reference. `typedoc/plugin.mjs` stops the build in two cases:

- the package exports a kind the TypeScript group doesn't list. Add the kind to `SIDEBAR` in the plugin
  and a `referenceGroup` for its folder in `astro.config.mjs`.
- a class isn't an Error. The sidebar lists classes as Errors, so rethink that group.
- a `{@link}` in the package's comments names nothing. That's a library bug: tell the user.

Then remove any sidebar group whose folder is now empty. Starlight shows an empty group as a heading that
expands to nothing. Check with:

```sh
ls src/content/docs/docs/pngt/reference/python/*/
find "src/content/docs/docs/pngt/reference/typescript/@pits_n_giggles/pngt" -type d
```

Note that autogenerate matches file paths, so the TypeScript paths keep the `@`, while routes drop it.

## 4. Read the new reference

Read the generated pages for what the Guide pages use: the file object, `Lap`, `Drivers`, `open()`, and
every error. The Python pages are under `reference/python/`, and the TypeScript pages are the `.md` files
under `reference/typescript/@pits_n_giggles/pngt/`. They are the source of truth for names, arguments,
return types and which calls are async.

## 5. Rewrite the Guide pages

Find every removed name in the Guide pages first:

```sh
cd src/content/docs/docs/pngt
grep -n "<old name>\|<old name>\|await f\." index.mdx getting-started.mdx concepts.mdx examples.mdx
```

Conventions of the pages:

- Python and TypeScript sit side by side in `<Tabs syncKey="lang">`. TypeScript's Node and browser
  variants sit in a nested `<Tabs syncKey="runtime">`. Keep the two languages in step: the same example
  in each tab.
- The examples use driver `5` and lap `12`, the file `race.pngt`, and the sensor `throttle`.
- Keep code lines to 70 characters or fewer, counting from the code's own indent. Longer ones, usually
  trailing comments, wrap in the code block. To check:

  ```sh
  awk 'FNR==1{inb=0} /```/{inb=!inb; next} inb && length($0)-match($0,/[^ ]/)+1 > 70 {print FILENAME":"FNR}' index.mdx getting-started.mdx concepts.mdx examples.mdx
  ```

  `spec.mdx` and the other synced pages are upstream text, so leave them alone.
- Don't hardcode versions or URLs. `src/data/pngt.ts` exports `py` and `js`, which carry the versions,
  PyPI and npm links, source and CDN URLs, and `issues`. They are derived from `pngt-docs.json`.
- Interpolated code, such as the CDN page in `examples.mdx`, goes through
  `src/components/docs/Code.astro`.
- The Errors table in `concepts.mdx` lists every exception. Its "Opening raises the first N" line must
  match the table's order.

## 6. Run every snippet against the real libraries

The sample files are in `<app repo>/tests/pngt_sample_data/`. `same_lap_v2.pngt` has a driver with
telemetry, a restricted driver, and the sensors `throttle`, `speed`, `gear` and `tyre_temp.surface.fl`.
The snippets' driver 5 and lap 12 aren't in it. Look up a real pair, as below, and substitute it.

**Python.** Use a venv in the scratchpad, with the exact release:

```sh
python -m venv <scratchpad>/snip/venv
<scratchpad>/snip/venv/Scripts/python -m pip install -q --no-cache-dir pngt==<py>
<scratchpad>/snip/venv/Scripts/python -I snip.py <sample.pngt>
```

In `snip.py`, pick a real pair, then paste in every snippet from the pages:

```python
D = next(d.driver_index for d in f.drivers if f.laps(d))
N = f.laps(D)[0].lap_number
```

Exercise the error paths the pages describe too, such as a missing lap, an unknown driver or a closed
file.

**TypeScript.** Put the check in a temporary folder inside the repo, so that `@pits_n_giggles/pngt`
resolves from `node_modules`:

- `.snipcheck/package.json` containing `{"type":"module"}`.
- `.snipcheck/tsconfig.json` with `strict`, `module` and `moduleResolution` set to `nodenext`,
  `noEmit`, and `types: ["node"]`.
- `.snipcheck/snip.ts` holding the snippets.

Run:

```sh
npx tsc -p .snipcheck/tsconfig.json
cp .snipcheck/snip.ts .snipcheck/snip.mts
node --experimental-strip-types .snipcheck/snip.mts <sample.pngt>
rm -rf .snipcheck
```

Type-checking under `strict` catches places where a snippet needs a `!` or a null check.

Fix the pages until every snippet runs and prints what the prose around it says.

## 7. Verify the site

```sh
npm run build
node .claude/skills/pngt-docs-update/linkcheck.mjs dist
```

The link checker covers every same-site link and anchor in the docs. One break is known and upstream:
`SPEC.md` links `#lap-telemetry-drivers_nnlap_nnnnpz`. Anything else is yours to fix.

Then confirm the changed pages render, through the user's dev server:

```sh
curl -s -m 10 http://localhost:4321/docs/pngt/examples/ | grep -c "<new name>"
```

## 8. Record it and report

- Add a dated note to the "Follow-ups" section of
  `<app repo>/plans/pngt-libraries/phase-8b-implementation.md`. Say what changed and what was verified.
  Strike through follow-ups that the release fixed, and add any new ones, such as unannotated
  attributes (empty Type cells) or names the reference shows without a link.
- Report to the user the pages to look at, as links on http://localhost:4321/docs/pngt/... and the
  plans note as http://localhost:8000/pngt-libraries/phase-8b-implementation/. Then ask whether to
  commit.

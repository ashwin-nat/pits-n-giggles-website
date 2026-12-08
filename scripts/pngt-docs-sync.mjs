// Brings the pngt docs up to a release of the readers:
//
//   npm run docs:sync -- --py 0.1.0 --js 0.1.1 [--ref <tag>]
//
// Checks both versions are published, writes the Python reference (from the PyPI wheel, with griffe in a
// temporary venv) and copies the format docs (SPEC.md, SENSORS.md, CHANGELOG.md) from the app repo at
// <ref>, pins the npm package (starlight-typedoc reads it at build), and records the versions in
// src/data/pngt-docs.json. <ref> defaults to the newer of the two release tags. Run by hand per release
// and commit the result. Needs Python 3.11+ on PATH, or in $PYTHON.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const REPO = 'ashwin-nat/pits-n-giggles';
const NPM_PACKAGE = '@pits_n_giggles/pngt';
const PY_PACKAGE = 'pngt';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS_DIR = path.join(ROOT, 'src/content/docs/docs/pngt');
const VERSIONS_FILE = path.join(ROOT, 'src/data/pngt-docs.json');
// The Python reference: an overview and a page per name, all generated, so the folder is rewritten whole.
const PY_REF_DIR = 'reference/python';
const PY_REF_ROUTE = '/docs/pngt/reference/python';

// The app repo's format docs, and where each one lands on the site.
const FORMAT_DOCS = [
  { file: 'SPEC.md', page: 'spec', route: '/docs/pngt/spec/', title: 'File format',
    description: 'The .pngt file format specification.' },
  { file: 'SENSORS.md', page: 'sensors', route: '/docs/pngt/sensors/', title: 'Sensors',
    description: 'Every sensor a .pngt file can record, with units.' },
  { file: 'CHANGELOG.md', page: 'format-changelog', route: '/docs/pngt/format-changelog/',
    title: 'Format changelog', description: 'Changes to the .pngt file format, by format version.' },
];

const { values: args } = parseArgs({
  options: { py: { type: 'string' }, js: { type: 'string' }, ref: { type: 'string' } },
  strict: true,
});
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
if (!VERSION.test(args.py ?? '') || !VERSION.test(args.js ?? '')) {
  fail('usage: npm run docs:sync -- --py <version> --js <version> [--ref <tag>]');
}
if (args.ref !== undefined && !/^[\w.\-/]+$/.test(args.ref)) fail(`Not a git ref: ${args.ref}`);

const pyTag = `pngt-py-v${args.py}`;
const jsTag = `pngt-js-v${args.js}`;

// 1. Everything is fetched and generated before anything in the repo changes.
await mustFetch(`https://pypi.org/pypi/${PY_PACKAGE}/${args.py}/json`, `${PY_PACKAGE} ${args.py} isn't on PyPI`);
await mustFetch(`https://registry.npmjs.org/${NPM_PACKAGE.replace('/', '%2f')}/${args.js}`,
  `${NPM_PACKAGE} ${args.js} isn't on npm`);

const ref = args.ref ?? await newerTag(pyTag, jsTag);
log(`format docs from ${ref}`);
const formatPages = [];
for (const doc of FORMAT_DOCS) {
  const url = `https://raw.githubusercontent.com/${REPO}/${ref}/lib/pngt/${doc.file}`;
  const text = await (await mustFetch(url, `${doc.file} not found at ${ref}`)).text();
  formatPages.push({ doc, body: formatDocBody(text, doc.file, ref) });
}

log(`Python reference for ${PY_PACKAGE} ${args.py}`);
const pythonRef = pythonReference(args.py);
// The sidebar lists the reference by group folder (astro.config.mjs): a group it doesn't list, such as
// constants coming back, would be pages no one finds.
const sidebar = fs.readFileSync(path.join(ROOT, 'astro.config.mjs'), 'utf8');
for (const group of new Set(pythonRef.pages.map((page) => page.path.split('/')[0]))) {
  if (!sidebar.includes(`\${PY_REF}/${group}\``)) {
    fail(`the Python reference has ${group}/, but the sidebar in astro.config.mjs has no ` +
      `referenceGroup for \`\${PY_REF}/${group}\`. Add one, then run this again.`);
  }
}

// 2. Write.
log(`pinning ${NPM_PACKAGE}@${args.js}`);
run(process.execPath, [npmCli(), 'install', '--save-dev', '--save-exact', `${NPM_PACKAGE}@${args.js}`], { cwd: ROOT });

for (const { doc, body } of formatPages) {
  writePage(`${doc.page}.mdx`, { title: doc.title, description: doc.description },
    `lib/pngt/${doc.file} at ${ref}`, body);
}
const pyLinks = `[PyPI](https://pypi.org/project/${PY_PACKAGE}/${args.py}/), ` +
  `[changelog](https://github.com/${REPO}/blob/${pyTag}/lib/pngt/package/CHANGELOG.md)`;
const pySource = `${PY_PACKAGE} ${args.py} from PyPI`;
// No previous and next links on reference pages, as starlight-typedoc's have none: in sidebar order they
// would step from one name to an unrelated one.
const noPagination = { prev: false, next: false };
fs.rmSync(path.join(DOCS_DIR, PY_REF_DIR), { recursive: true, force: true });
writePage(`${PY_REF_DIR}/index.mdx`,
  { title: 'Python reference', description: `Every public name in the ${PY_PACKAGE} Python package.`,
    ...noPagination },
  pySource, `For \`${PY_PACKAGE}\` ${args.py} (${pyLinks}).\n\n${pythonRef.overview}`);
for (const page of pythonRef.pages) {
  writePage(`${PY_REF_DIR}/${page.path}.mdx`,
    { title: page.title, description: page.description, ...noPagination }, pySource, page.body, { quiet: true });
}
log(`wrote ${pythonRef.pages.length} pages under ${path.relative(ROOT, path.join(DOCS_DIR, PY_REF_DIR))}`);

fs.writeFileSync(VERSIONS_FILE, JSON.stringify({ py: args.py, js: args.js, ref }, null, 2) + '\n');
log(`wrote ${path.relative(ROOT, VERSIONS_FILE)}`);
log('done: review the diff, build, and commit');

// ---------------------------------------------------------------------------------------------------------

function log(message) {
  console.log(`docs:sync: ${message}`);
}

function fail(message) {
  console.error(`docs:sync: ${message}`);
  process.exit(1);
}

async function mustFetch(url, message) {
  const response = await fetch(url, { headers: { 'user-agent': 'pngt-docs-sync' } });
  if (!response.ok) fail(`${message} (${response.status} from ${url})`);
  return response;
}

// The tag whose commit is later.
async function newerTag(a, b) {
  const date = async (tag) => {
    const response = await mustFetch(`https://api.github.com/repos/${REPO}/commits/${tag}`, `No tag ${tag}`);
    return new Date((await response.json()).commit.committer.date);
  };
  const [dateA, dateB] = [await date(a), await date(b)];
  return dateA >= dateB ? a : b;
}

// A format doc as a page body: its H1 is the page title, so it goes, and so do HTML comments, which MDX
// can't hold. Links between the three docs point at their pages, titled if the text was the file name;
// other relative links point at GitHub.
function formatDocBody(text, file, ref) {
  let lines = text.replace(/\r\n/g, '\n').split('\n');
  const h1 = lines.findIndex((line) => line.trim() !== '');
  if (!lines[h1].startsWith('# ')) fail(`${file} doesn't start with a # heading`);
  lines = lines.slice(h1 + 1).filter((line) => !/^\s*<!--.*-->\s*$/.test(line));

  let inFence = false;
  const out = lines.map((line) => {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) return line;
    if (line.includes('<!--')) fail(`${file} has a multi-line HTML comment, which MDX can't hold`);
    return line.replace(/\[([^\]]*)\]\(([^)\s]+)\)/g, (_, linkText, target) => {
      // Link text that is just a format doc's file name becomes that page's title.
      const doc = FORMAT_DOCS.find((d) => d.file === linkText);
      return `[${doc ? doc.title : linkText}](${linkTarget(target, ref)})`;
    });
  });
  return out.join('\n').trim();
}

function linkTarget(target, ref) {
  if (/^([a-z]+:|#|\/)/i.test(target)) return target;
  const [file, anchor] = target.split('#');
  const doc = FORMAT_DOCS.find((d) => d.file === file);
  if (doc) return doc.route + (anchor ? `#${anchor}` : '');
  return `https://github.com/${REPO}/blob/${ref}/lib/pngt/${target}`;
}

// The Python reference's pages, written by scripts/pngt_reference.py inside a temporary venv:
// { overview, pages: [{ path, title, description, body }] }.
function pythonReference(version) {
  const python = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pngt-docs-'));
  try {
    const venv = path.join(tmp, 'venv');
    run(python, ['-m', 'venv', venv]);
    const venvPython = path.join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    // No cache: right after a release, pip's cached index doesn't have the new version yet.
    run(venvPython, ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '--no-cache-dir',
      `${PY_PACKAGE}==${version}`, 'griffe>=2,<3']);
    const out = path.join(tmp, 'python.json');
    run(venvPython, ['-I', path.join(ROOT, 'scripts/pngt_reference.py'), out, PY_REF_ROUTE]);
    return JSON.parse(fs.readFileSync(out, 'utf8'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// `fields` is the frontmatter. Its values are written as JSON, which YAML reads as written.
function writePage(relPath, fields, source, body, { quiet = false } = {}) {
  const file = path.join(DOCS_DIR, relPath);
  const lines = Object.entries(fields).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
  const frontmatter = `---\n${lines.join('\n')}\n---\n`;
  const note = `{/* Generated by \`npm run docs:sync\` from ${source}. Don't edit by hand. */}\n`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${frontmatter}\n${note}\n${body}\n`);
  if (!quiet) log(`wrote ${path.relative(ROOT, file)}`);
}

// npm's own CLI script, run with node: no shell needed for npm.cmd on Windows. npm run sets it.
function npmCli() {
  if (!process.env.npm_execpath) fail('run this through npm: npm run docs:sync -- ...');
  return process.env.npm_execpath;
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { stdio: 'inherit', ...options });
  if (result.error) fail(`${command}: ${result.error.message}`);
  if (result.status !== 0) fail(`${command} ${commandArgs.join(' ')} exited with ${result.status}`);
}

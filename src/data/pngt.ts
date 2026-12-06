// The pngt releases the docs describe, and the links that depend on them. The versions come from
// pngt-docs.json, which `npm run docs:sync` writes: pages import this module rather than hard-code either.

import docs from './pngt-docs.json';

const repo = 'https://github.com/ashwin-nat/pits-n-giggles';

/** `pngt` on PyPI. */
export const py = {
  version: docs.py,
  pypi: `https://pypi.org/project/pngt/${docs.py}/`,
  source: `${repo}/tree/pngt-py-v${docs.py}/lib/pngt`,
};

/** `@pits_n_giggles/pngt` on npm. */
export const js = {
  version: docs.js,
  npm: `https://www.npmjs.com/package/@pits_n_giggles/pngt/v/${docs.js}`,
  source: `${repo}/tree/pngt-js-v${docs.js}/lib-ts/pngt`,
  // The single-file build for a page with no build step, on the release's major.minor line.
  cdn: `https://cdn.jsdelivr.net/npm/@pits_n_giggles/pngt@${docs.js.split('.').slice(0, 2).join('.')}/dist/pngt.browser.js`,
};

export const issues = `${repo}/issues/new?template=pngt.yml`;

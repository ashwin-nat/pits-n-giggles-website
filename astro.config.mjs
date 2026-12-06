// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import mdx from '@astrojs/mdx';
import starlight from '@astrojs/starlight';
import starlightTypeDoc, { typeDocSidebarGroup } from 'starlight-typedoc';

import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  integrations: [
    // The pngt docs, under /docs/pngt/. Everything else is the site's own pages.
    starlight({
      title: "pngt docs | Pits n' Giggles",
      favicon: '/logo.png',
      customCss: ['./src/styles/docs.css'],
      // The site's look: its NavBar, footer, fonts and analytics, dark only.
      components: {
        Head: './src/components/starlight/Head.astro',
        Header: './src/components/starlight/Header.astro',
        PageFrame: './src/components/starlight/PageFrame.astro',
        Sidebar: './src/components/starlight/Sidebar.astro',
        MobileMenuFooter: './src/components/starlight/MobileMenuFooter.astro',
        ThemeProvider: './src/components/starlight/ThemeProvider.astro',
        ThemeSelect: './src/components/starlight/ThemeSelect.astro',
      },
      // The site has its own 404 page.
      disable404Route: true,
      // Expressive Code would take over every code block on the site, the blog's included. Turned off,
      // the docs use the same Shiki setup (markdown.shikiConfig) as the blog.
      expressiveCode: false,
      plugins: [
        // The TypeScript reference, generated at build from the pinned @pits_n_giggles/pngt's types.
        // Its output is gitignored.
        starlightTypeDoc({
          // One per import path, named after it (see typedoc/README.md).
          entryPoints: ['./typedoc/pngt.d.ts', './typedoc/pngt-node.d.ts'],
          tsconfig: './tsconfig.typedoc.json',
          typeDoc: {
            // The overview's title, which TypeDoc otherwise takes from the site's package.json.
            name: 'TypeScript reference',
            // Drops constructors and members inherited from Error (see typedoc/plugin.mjs).
            plugin: ['./typedoc/plugin.mjs'],
            // The overview page at reference/typescript/ itself, rather than at .../readme/.
            entryFileName: 'index',
            // "Defined in: .../dist/index.d.ts:36" says nothing to a reader of the docs.
            disableSources: true,
            // Signatures as code blocks and members as tables, like the Python reference.
            useCodeBlocks: true,
            parametersFormat: 'table',
            interfacePropertiesFormat: 'table',
            classPropertiesFormat: 'table',
            typeDeclarationFormat: 'table',
          },
          output: 'docs/pngt/reference/typescript',
          sidebar: { label: 'TypeScript' },
        }),
      ],
      sidebar: [
        {
          label: 'Guide',
          items: [
            { label: 'Overview', slug: 'docs/pngt' },
            'docs/pngt/getting-started',
            'docs/pngt/concepts',
            'docs/pngt/examples',
          ],
        },
        {
          label: 'Reference',
          items: [
            // A page per name, written by docs:sync, grouped as the TypeScript reference is.
            {
              label: 'Python',
              items: ['functions', 'classes', 'constants', 'exceptions'].map((group) => ({
                label: group[0].toUpperCase() + group.slice(1),
                collapsed: true,
                items: [{ autogenerate: { directory: `docs/pngt/reference/python/${group}` } }],
              })),
            },
            // Filled in by starlight-typedoc.
            typeDocSidebarGroup,
          ],
        },
        {
          label: 'Format',
          items: ['docs/pngt/sensors', 'docs/pngt/spec', 'docs/pngt/format-changelog'],
        },
      ],
    }),
    mdx(),
    sitemap(),
  ],
  // Astro 7's default ('jsx') drops spaces between inline elements and the text around them.
  compressHTML: true,
  // Left unset, Starlight turns on prefetching for every link on the site.
  prefetch: false,
  markdown: {
    shikiConfig: {
      theme: 'dracula',
      wrap: true
    }
  },
  vite: {
    plugins: [tailwindcss()],
    server: {
      allowedHosts: ['.ngrok-free.app'],
    },
  },
  site: 'https://pitsngiggles.com',
});
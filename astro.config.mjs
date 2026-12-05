// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import mdx from '@astrojs/mdx';
import starlight from '@astrojs/starlight';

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
            { label: 'Python', slug: 'docs/pngt/reference/python' },
            { label: 'TypeScript', slug: 'docs/pngt/reference/typescript' },
          ],
        },
        {
          label: 'Format',
          items: ['docs/pngt/sensors', 'docs/pngt/spec', 'docs/pngt/format-changelog'],
        },
        // Temporary sample content for styling the docs. Remove before the docs ship.
        {
          label: 'Samples',
          items: ['docs/pngt/samples/malloc', 'docs/pngt/samples/calloc', 'docs/pngt/samples/free'],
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
import mdx from '@astrojs/mdx'
import react from '@astrojs/react'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'
import expressiveCode from 'astro-expressive-code'
import robotsTxt from 'astro-robots-txt'
import { rehypePlugins, remarkPlugins } from './plugins'
import { SITE } from './src/config'

export default defineConfig({
  site: SITE.website,
  trailingSlash: 'always',
  base: SITE.base,
  prefetch: {
    prefetchAll: false,
    defaultStrategy: 'hover',
  },
  vite: {
    plugins: [tailwindcss()],
    server: {
      headers: {
        'Access-Control-Allow-Origin': '*',
      },
    },
    preview: {
      headers: {
        'Access-Control-Allow-Origin': '*',
      },
    },
  },
  markdown: {
    syntaxHighlight: false,
    remarkPlugins,
    rehypePlugins,
  },
  integrations: [expressiveCode(), mdx(), react(), sitemap(), robotsTxt()],
})

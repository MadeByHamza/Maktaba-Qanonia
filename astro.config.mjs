// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwind from '@tailwindcss/vite';

// Project page: https://<owner>.github.io/<repo>/
// The base follows the repository name, so renaming the repo needs a rebuild, not an edit.
const owner = process.env.GITHUB_REPOSITORY_OWNER || 'MadeByHamza';
const repo = process.env.GITHUB_REPOSITORY?.split('/')[1] || 'Maktaba-Qanonia';
const base = process.env.BASE_PATH || `/${repo}`;

export default defineConfig({
  site: `https://${owner}.github.io`,
  base,
  trailingSlash: 'ignore',
  integrations: [react()],
  vite: { plugins: [tailwind()] },
});

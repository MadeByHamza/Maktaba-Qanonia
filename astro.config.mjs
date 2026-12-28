// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwind from '@tailwindcss/vite';

// Project page: https://madebyhamza.github.io/maktaba/
export default defineConfig({
  site: 'https://madebyhamza.github.io',
  base: '/maktaba',
  trailingSlash: 'ignore',
  integrations: [react()],
  vite: { plugins: [tailwind()] },
});

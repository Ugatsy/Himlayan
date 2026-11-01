import { defineConfig } from 'vitest/config';

/**
 * Deliberately separate from vite.config.js.
 *
 * The app's own Vite config wires up the Laravel plugin, Tailwind, and an SSR
 * build mode that none of this needs — reusing it would make a unit-test run
 * depend on infrastructure built for serving pages. This file only resolves
 * the same `@` alias the app uses, so a test can import app code with the
 * same paths it uses itself.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': '/resources/js',
    },
  },
  test: {
    environment: 'node',
    include: ['resources/js/**/*.test.ts'],
  },
});

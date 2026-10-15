import { defineConfig } from 'vite';
import laravel from 'laravel-vite-plugin';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Two different bundles come out of this one config.
 *
 * The client build (`vite build`) produces hashed browser assets plus the Vite
 * manifest, and emits a React warning when `build.rollupOptions.output` is set
 * at all — hence the separate `manifest: true` below rather than leaning on the
 * plugin's own setting.
 *
 * The SSR build (`npm run build:ssr`) produces a single Node module at
 * `bootstrap/ssr/ssr.js`, which `Inertia\Ssr\BundleDetector` looks for. It runs
 * with no DOM, so it needs neither the Laravel plugin (manifest, dev server,
 * hot-file rewriting — all meaningless in Node) nor Tailwind (the SSR entry
 * imports no stylesheet), and vendor code must stay bundled rather than split
 * into chunks the Node process would have to resolve at runtime.
 */
export default defineConfig(({ isSsrBuild }) => ({
    // The SSR bundle is a Node module, not a directory of servable assets. Vite
    // otherwise copies `publicDir` into the outDir on every build, which would
    // duplicate the entire public directory next to `ssr.js`.
    publicDir: isSsrBuild ? false : 'public',
    plugins: [
        ...(isSsrBuild ? [] : [laravel({ input: 'resources/js/app.tsx', refresh: true })]),
        react(),
        ...(isSsrBuild ? [] : [tailwindcss()]),
    ],
    resolve: {
        alias: {
            '@': '/resources/js',
            '@content': '/resources/content',
        },
    },
    build: {
        // `manifest` is deliberately NOT set for the client build: the Laravel
        // plugin defaults it to `vite-manifest.json`, which is the filename
        // `@vite(...)` directives and `Vite::` resolve against. Setting it here
        // to `true` would emit `manifest.json` and silently break asset URLs.
        ...(isSsrBuild
            ? {
                  ssr: 'resources/js/ssr.tsx',
                  // One file the Node process can require directly, rather
                  // than chunks it would have to resolve at runtime.
                  rollupOptions: { output: { codeSplitting: false } },
              }
            : {
                  rollupOptions: {
                      output: {
                          manualChunks(id) {
                              if (id.includes('node_modules')) {
                                  if (id.includes('react-dom') || id.includes('@inertiajs/react') || id.includes('/react/')) {
                                      return 'vendor-react';
                                  }
                                  if (id.includes('motion') || id.includes('framer-motion')) {
                                      return 'vendor-motion';
                                  }
                                  if (id.includes('leaflet') || id.includes('react-leaflet') || id.includes('@react-leaflet')) {
                                      return 'vendor-leaflet';
                                  }
                                  if (id.includes('recharts') || id.includes('d3-')) {
                                      return 'vendor-recharts';
                                  }
                                  if (id.includes('xlsx') || id.includes('xlsx/')) {
                                      return 'vendor-xlsx';
                                  }
                              }
                          },
                      },
                  },
              }),
    },
}));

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

    // noExternal: bundle EVERY dependency into ssr.js.
    //
    // An SSR build externalises bare imports by default, so the output resolves
    // react, motion and friends from node_modules at boot — and
    // `laravel-vite-plugin/inertia-helpers` with them, which is a
    // devDependency. The Docker assets stage runs `npm prune --omit=dev`, so in
    // production that import threw ERR_MODULE_NOT_FOUND, the Node process died,
    // and every page fell back to the empty client-rendered shell while the
    // server-rendered <head> carried on looking perfectly healthy. That failure
    // was invisible for exactly that reason.
    //
    // A self-contained bundle removes the whole class of problem and lets the
    // runtime image ship without node_modules at all.
    //
    // This is the top-level `ssr` key: since Vite 6 it moved out of `build.ssr`,
    // where it is silently ignored.
    ...(isSsrBuild ? { ssr: { noExternal: true } } : {}),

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
                  // The entry comes from `--ssr resources/js/ssr.tsx` on the CLI
                  // (see the build:ssr script), so nothing else is needed here.
                  //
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

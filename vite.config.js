import { defineConfig } from 'vite';
import laravel from 'laravel-vite-plugin';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
    plugins: [
        laravel({
            input: 'resources/js/app.tsx',
            refresh: true,
        }),
        react(),
        tailwindcss(),
    ],
    resolve: {
        alias: {
            '@': '/resources/js',
        },
    },
    build: {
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
    },
});

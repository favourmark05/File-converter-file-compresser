import { fileURLToPath, URL } from 'node:url'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import tailwindcss from '@tailwindcss/vite'

/**
 * Serves pdf.js character maps (CJK text) and standard fonts from /pdfjs/ – in dev and in the
 * build – so PDF conversion never needs a CDN.
 */
function pdfjsAssets(): Plugin {
  const root = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url))
  const dirs = ['cmaps', 'standard_fonts']
  return {
    name: 'slimfile:pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const [dir, file] = (req.url ?? '').replace(/^\//, '').split('?')[0]!.split('/')
        if (!dir || !file || !dirs.includes(dir) || file.includes('..')) return next()
        try {
          res.end(readFileSync(join(root, dir, file)))
        } catch {
          next()
        }
      })
    },
    generateBundle() {
      for (const dir of dirs) {
        for (const file of readdirSync(join(root, dir))) {
          this.emitFile({ type: 'asset', fileName: `pdfjs/${dir}/${file}`, source: readFileSync(join(root, dir, file)) })
        }
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), vueDevTools(), tailwindcss(), pdfjsAssets()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  worker: {
    // ES module workers so optimizers can be code-split and lazy-loaded inside the worker.
    format: 'es',
  },
  optimizeDeps: {
    // These packages locate their .wasm files via `new URL(..., import.meta.url)`.
    // Pre-bundling would break that, so they are served as-is.
    exclude: ['@jsquash/oxipng', '@jsquash/webp', '@jsquash/jpeg', '@jsquash/avif'],
  },
  build: {
    target: 'es2022',
    // pdf.js, pdfmake (with its fonts) and svgo are large but only ever loaded on demand,
    // inside the worker or when a conversion needs them; the entry chunk stays ~125 kB.
    chunkSizeWarningLimit: 1300,
  },
})

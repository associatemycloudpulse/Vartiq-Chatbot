import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const src = path.resolve(import.meta.dirname, 'src')

/**
 * Stamps every production build into dist/sw.js (the "__BUILD_ID__" placeholder), so each deploy changes the service worker file:
 * that is how browsers notice an update and the worker deletes the previous version's cache (public/sw.js).
 * Used in: this file (plugins).
 */
const stampServiceWorker = () => {
  let outDir = ''
  return {
    name: 'stamp-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const file = path.join(outDir, 'sw.js')
      if (!fs.existsSync(file)) return
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('__BUILD_ID__', Date.now().toString(36)))
    },
  }
}

/**
 * flag-icons ships two flag sets (4x3 and 1x1) and the app only uses the 4x3 one (`fi fi-xx`, never `fis`). Dropping the 1x1
 * rules removes ~270 unused SVG files from dist and halves the stylesheet.
 * Used in: this file (plugins).
 */
const dropSquareFlags = () => ({
  name: 'drop-square-flags',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('flag-icons.min.css')) return null
    return code.replace(/.fi-[a-z0-9-]+.fis{[^}]*}/g, '')
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [dropSquareFlags(), react(), stampServiceWorker()],
  // Unit tests (npm test): the Redux slices and helpers run in plain Node, no browser needed.
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
  },
  build: {
    // Flags stay separate files (fetched only when a flag is shown) instead of ~200 KB of base64 inside the PhoneInput stylesheet.
    assetsInlineLimit: (file) => (file.includes('flag-icons') ? false : undefined),
    rolldownOptions: {
      output: {
        // Hashed names: a changed file gets a new URL, so /assets can be cached forever (README, "Deploying").
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        // Libraries change far less often than the app: separate chunks stay cached across deploys.
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'router-vendor', test: /node_modules[\\/](react-router|react-router-dom)[\\/]/, priority: 20 },
            { name: 'state-vendor', test: /node_modules[\\/](@reduxjs|redux|react-redux|immer|reselect|redux-thunk)[\\/]/, priority: 20 },
            { name: 'i18n-vendor', test: /node_modules[\\/](i18next|react-i18next)[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
  resolve: {
    alias: [
      {
        find: /^(assets|components|helpers|layouts|locales|pages|routes|services|store|utils)\//,
        replacement: `${src}/$1/`,
      },
    ],
  },
})

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// `base: './'` keeps asset URLs relative so the build works under a GitHub Pages subpath.
export default defineConfig({
  base: './',
  plugins: [react()],
  // ES module workers can code-split: the classifier worker loads transformers.js on demand.
  worker: { format: 'es' },
  build: {
    // The two large chunks load lazily: the rule engine (phone metadata and the
    // public suffix list) after first paint, transformers.js only in the worker.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'engine', test: /src\/(engine|gym)\/|node_modules\/(libphonenumber-js|tldts|tldts-core|linkifyjs)\// }],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
})

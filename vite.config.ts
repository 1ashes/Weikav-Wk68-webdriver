import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative base keeps the static build working from a GitHub Pages project
// path (https://user.github.io/<repo>/) without any extra configuration.
export default defineConfig({
  base: './',
  plugins: [react()],
})

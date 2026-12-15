import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// VITE_BASE is set by the GitHub Pages workflow (the site lives under /<repo>/).
// Port 5180 is fixed so the local sign-in and saved settings stay on one address.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
  server: { port: 5180, strictPort: true },
})

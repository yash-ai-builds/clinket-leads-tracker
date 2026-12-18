import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// Production builds get a Content-Security-Policy: the page may only load code from itself and
// only talk to Supabase and the map tiles (images, e.g. business logos, may come from any https address). GitHub Pages can't send security headers, so it's a <meta>.
function securityMeta(env: Record<string, string>): Plugin {
  const supa = (env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
  const connect = ["'self'", 'https://tiles.openfreemap.org', ...(supa ? [supa, supa.replace(/^https/, 'wss')] : [])]
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connect.join(' ')}`,
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  return {
    name: 'security-meta',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      { tag: 'meta', attrs: { name: 'referrer', content: 'strict-origin-when-cross-origin' }, injectTo: 'head-prepend' },
      { tag: 'meta', attrs: { name: 'robots', content: 'noindex, nofollow' }, injectTo: 'head-prepend' },
    ],
  }
}

// VITE_BASE is set by the GitHub Pages workflow (the site lives under /<repo>/).
// Port 5180 is fixed so the local sign-in and saved settings stay on one address.
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env } as Record<string, string>
  return {
    base: process.env.VITE_BASE ?? '/',
    plugins: [react(), securityMeta(env)],
    server: { port: 5180, strictPort: true },
  }
})

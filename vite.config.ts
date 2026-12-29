import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Content-Security-Policy for the built app. The key that signs orders is kept in this browser, so the
 * page may only run its own scripts and only talk to Hyperliquid and our Supabase project. This
 * makes it much harder for injected code to run, load more code or send the key to another server.
 * (Clickjacking protection has to be a real header: see public/_headers.)
 */
function csp(supabaseUrl: string | undefined): Plugin {
  const backend = supabaseUrl ? new URL(supabaseUrl).origin : null;
  const connect = [
    "'self'",
    'data:',
    'https://api.hyperliquid.xyz',
    'wss://api.hyperliquid.xyz',
    'https://api.hyperliquid-testnet.xyz',
    'wss://api.hyperliquid-testnet.xyz',
    'https://stats-data.hyperliquid.xyz',
    ...(backend ? [backend, backend.replace(/^http/, 'ws')] : []),
  ];
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "img-src 'self' data: blob:",
    `connect-src ${connect.join(' ')}`,
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ');
  return {
    name: 'hyperspace-csp',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  };
}

// Relative base so the built app also works from a sub-path or a static host.
export default defineConfig(({ mode }) => ({ plugins: [react(), csp(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL)], base: './' }));

import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// TODO(security): GitHub Pages does not allow configuring custom HTTP response headers.
// We inject a strict CSP <meta> tag for production builds here, omitting directives ignored
// in <meta> tags (such as `frame-ancestors`). If moved to Firebase Hosting or behind a
// CDN/proxy later, also set HTTP response headers:
//   - Content-Security-Policy (including `frame-ancestors 'none'`)
//   - X-Frame-Options: DENY
//   - X-Content-Type-Options: nosniff
//   - Permissions-Policy: camera=(), microphone=(), geolocation=()
//   - Cache-Control: no-store (on index.html / dynamic routes)
// Note: `apis.google.com`, `accounts.google.com`, and `*.firebaseapp.com` are scoped
// strictly for Firebase Google Sign-In popup/iframe authentication flow.
const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com",
  "style-src 'self'",
  "img-src 'self' data: blob: https://firebasestorage.googleapis.com",
  "media-src 'self' blob: https://firebasestorage.googleapis.com",
  "font-src 'self' data:",
  "frame-src 'self' blob: https://*.firebaseapp.com https://accounts.google.com https://firebasestorage.googleapis.com",
  "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://firebasestorage.googleapis.com https://firebase.googleapis.com https://firebaseinstallations.googleapis.com https://www.googleapis.com https://apis.google.com wss://firestore.googleapis.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function productionCspPlugin(): Plugin {
  return {
    name: "inject-production-csp",
    apply: "build",
    transformIndexHtml(html) {
      const metaTag = `  <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />\n`;
      return html.replace("<head>\n", `<head>\n${metaTag}`);
    },
  };
}

const rawBase = process.env.VITE_BASE_PATH?.trim() || "/nook/";
const normalizedBase = rawBase.replace(/^\/+|\/+$/g, "");
const BASE_PATH = normalizedBase ? `/${normalizedBase}/` : "/";

export default defineConfig({
  base: BASE_PATH,
  plugins: [
    react(),
    productionCspPlugin(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        id: BASE_PATH,
        name: "Nook",
        short_name: "Nook",
        description: "Your quiet space for 1-on-1 chats & notes to self",
        theme_color: "#0d9488",
        background_color: "#eff4f1",
        display: "standalone",
        scope: BASE_PATH,
        start_url: BASE_PATH,
        icons: [
          {
            src: `${BASE_PATH}logo-192.png`,
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: `${BASE_PATH}logo.png`,
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: `${BASE_PATH}logo.png`,
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      injectRegister: "auto",
      includeAssets: ["logo.svg", "logo.png", "logo-192.png"],
    }),
  ],
});
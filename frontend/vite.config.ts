import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'RU Sistema',
        short_name: 'RU Sistema',
        description:
          'Cardápio, avaliação de satisfação e painel administrativo do Restaurante Universitário da UFSC Araranguá',
        lang: 'pt-BR',
        start_url: '/',
        display: 'standalone',
        // Paleta de docs/visao-geral.md: papel (fundo da tela de splash) e azul
        // institucional UFSC (cor de tema — cabeçalho, barra do navegador).
        background_color: '#EDE8D8',
        theme_color: '#004F80',
        icons: [
          {
            // PNGs gerados a partir de public/icons/icon.svg — ver
            // frontend/scripts/generate-icons.mjs (npm run generate:icons -w frontend).
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        // RF15 — tratadores de push e de clique na notificação
        // (public/push-sw.js), somados ao service worker gerado pelo Workbox.
        importScripts: ['push-sw.js'],
      },
      devOptions: {
        enabled: true,
      },
    }),
  ],
});

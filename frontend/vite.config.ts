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
          'Cardápio, avaliação de satisfação e painel administrativo do Restaurante Universitário',
        lang: 'pt-BR',
        start_url: '/',
        display: 'standalone',
        // Paleta do CLAUDE.md: papel (fundo) e carvão (tema/base do ícone)
        background_color: '#EDE8D8',
        theme_color: '#22241F',
        icons: [
          {
            // Ícone provisório (SVG) — trocar por artes finais (PNG 192/512) antes do deploy.
            src: '/icons/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      devOptions: {
        enabled: true,
      },
    }),
  ],
});

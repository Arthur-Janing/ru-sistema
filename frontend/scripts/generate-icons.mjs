#!/usr/bin/env node
// Gera os PNGs do ícone do PWA (192x192 e 512x512) a partir do SVG fonte em
// public/icons/icon.svg. Rodar de novo sempre que o SVG fonte mudar.
//
// Uso: node scripts/generate-icons.mjs  (ou: npm run generate:icons -w frontend)

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const iconsDir = resolve(__dirname, '../public/icons');
const sourceSvg = resolve(iconsDir, 'icon.svg');

const sizes = [192, 512];

async function main() {
  const svgBuffer = readFileSync(sourceSvg);

  for (const size of sizes) {
    const outPath = resolve(iconsDir, `icon-${size}.png`);
    // density alta antes do resize final para manter o texto nítido também
    // no PNG de 512.
    await sharp(svgBuffer, { density: 384 }).resize(size, size).png().toFile(outPath);
    console.log(`gerado ${outPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

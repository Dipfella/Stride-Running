// Genera las imágenes fuente (assets/*.png) del icono y la pantalla de inicio a partir de SVG.
// Después `npm run assets` (@capacitor/assets) crea todos los tamaños para Android e iOS.
// Uso: node scripts/generate-source-assets.mjs
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = (rel) => fileURLToPath(new URL(rel, import.meta.url));

const ACCENT = '#e85b35';
mkdirSync(file('../assets/'), { recursive: true });

// Flecha "↗" del logo, dibujada como trazo (no depende de fuentes).
const arrow = (size, stroke, color = '#fff', scale = 0.36) => {
  const c = size / 2;
  const h = (size * scale) / 2;
  const head = h * 0.95;
  return `<g fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">
    <path d="M ${c - h} ${c + h} L ${c + h} ${c - h}"/>
    <path d="M ${c + h - head} ${c - h} L ${c + h} ${c - h} L ${c + h} ${c - h + head}"/>
  </g>`;
};

const svg = (size, body, bg = 'none') =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${
    bg === 'none' ? '' : `<rect width="${size}" height="${size}" fill="${bg}"/>`
  }${body}</svg>`);

const S = 1024;
// Icono completo (iOS y Android heredado): fondo naranja + flecha blanca.
await sharp(svg(S, arrow(S, 92), ACCENT)).png().toFile(file('../assets/icon-only.png'));
// Icono adaptativo Android: primer plano (zona segura ~66 %) y fondo.
await sharp(svg(S, arrow(S, 70, '#fff', 0.26))).png().toFile(file('../assets/icon-foreground.png'));
await sharp(svg(S, '', ACCENT)).png().toFile(file('../assets/icon-background.png'));

// Pantalla de inicio: logo centrado.
const SP = 2732;
const logo = (bg) => {
  const box = 420;
  const x = (SP - box) / 2;
  return `<rect width="${SP}" height="${SP}" fill="${bg}"/>
    <rect x="${x}" y="${x}" width="${box}" height="${box}" rx="${box * 0.3}" fill="${ACCENT}"/>
    <g transform="translate(${x} ${x})">${arrow(box, 40)}</g>`;
};
await sharp(svg(SP, logo('#f4f6f8'))).png().toFile(file('../assets/splash.png'));
await sharp(svg(SP, logo('#17212b'))).png().toFile(file('../assets/splash-dark.png'));

// Favicon para la versión web.
mkdirSync(file('../src/public/'), { recursive: true });
await sharp(svg(S, arrow(S, 92), ACCENT)).resize(192, 192).png().toFile(file('../src/public/favicon.png'));

console.log('Imágenes fuente generadas en assets/');

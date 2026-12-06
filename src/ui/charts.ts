/** Dibujo en canvas: gráfica semanal y mapa del recorrido (mismo estilo que la versión web). */
import { fmtKm, LOCALE } from '../core/format';
import type { TrackPoint } from '../core/tracker';

function prepare(canvas: HTMLCanvasElement, minW: number, minH: number) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(minW, rect.width) * dpr;
  canvas.height = Math.max(minH, rect.height) * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: canvas.width / dpr, h: canvas.height / dpr };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function renderWeeklyChart(canvas: HTMLCanvasElement, data: { weeks: Date[]; values: number[] }): string {
  const { ctx, w, h } = prepare(canvas, 300, 160);
  const p = { l: 34, r: 10, t: 12, b: 28 };
  const cw = w - p.l - p.r;
  const ch = h - p.t - p.b;
  const { weeks, values } = data;
  const max = Math.max(5, Math.ceil(Math.max(...values, 0) / 5) * 5);
  const ticks = 4;
  ctx.clearRect(0, 0, w, h);
  ctx.font = '11px system-ui';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= ticks; i++) {
    const v = (max * i) / ticks;
    const y = p.t + ch - (v / max) * ch;
    ctx.strokeStyle = '#edf0f3';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.l, y);
    ctx.lineTo(w - p.r, y);
    ctx.stroke();
    ctx.fillStyle = '#89939d';
    ctx.fillText(Number.isInteger(v) ? String(v) : v.toFixed(1), p.l - 8, y);
  }
  const step = cw / weeks.length;
  const bw = Math.min(28, step * 0.55);
  const last = values.length - 1;
  values.forEach((v, i) => {
    const x = p.l + i * step + (step - bw) / 2;
    const barH = (v / max) * ch;
    const y = p.t + ch - barH;
    ctx.fillStyle = i === last ? '#e85b35' : '#f4b09c';
    roundRect(ctx, x, y, bw, Math.max(2, barH), 6);
    ctx.fill();
    // En pantallas estrechas se etiqueta una semana sí y otra no (siempre la actual) para que no se encimen.
    const every = step < 44 ? 2 : 1;
    if ((last - i) % every !== 0) return;
    ctx.fillStyle = '#89939d';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(weeks[i].toLocaleDateString(LOCALE, { day: '2-digit', month: 'short' }), x + bw / 2, p.t + ch + 9);
  });
  return `${fmtKm(values[last] ?? 0)} km esta semana`;
}

/** Dibuja la ruta. Devuelve false si no hay puntos (para mostrar el texto de ayuda). */
export function drawRoute(canvas: HTMLCanvasElement, points: TrackPoint[]): boolean {
  const { ctx, w, h } = prepare(canvas, 250, 120);
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = '#ffffff0b';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 28) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  if (!points.length) return false;
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (const p of points) {
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    minLon = Math.min(minLon, p.lon);
    maxLon = Math.max(maxLon, p.lon);
  }
  if (maxLat - minLat < 0.00008) { minLat -= 0.00004; maxLat += 0.00004; }
  if (maxLon - minLon < 0.00008) { minLon -= 0.00004; maxLon += 0.00004; }
  const pad = 24;
  // Corrección de longitud por latitud para que la forma no se deforme lejos del ecuador.
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180) || 1;
  const scale = Math.min((w - pad * 2) / ((maxLon - minLon) * k), (h - pad * 2) / (maxLat - minLat));
  const cx = (minLon + maxLon) / 2;
  const cy = (minLat + maxLat) / 2;
  const xy = (p: TrackPoint) => ({ x: w / 2 + (p.lon - cx) * k * scale, y: h / 2 - (p.lat - cy) * scale });
  ctx.beginPath();
  points.forEach((p, i) => {
    const q = xy(p);
    if (i === 0 || p.seg !== points[i - 1].seg) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  });
  ctx.strokeStyle = '#e85b35';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  const first = xy(points[0]);
  const lastP = xy(points[points.length - 1]);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(first.x, first.y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e85b35';
  ctx.beginPath();
  ctx.arc(first.x, first.y, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#58d39b';
  ctx.beginPath();
  ctx.arc(lastP.x, lastP.y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.stroke();
  return true;
}

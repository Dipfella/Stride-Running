/** Utilidades de formato y fechas (sin dependencias de DOM ni de Capacitor). */

export const LOCALE = 'es-CO';

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Formatea segundos como m:ss o h:mm:ss. Devuelve "--:--" para valores inválidos. */
export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '--:--';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

export const formatDuration = formatTime;

/** Kilómetros con 1–2 decimales en formato local. */
export function fmtKm(n: number | string | undefined): string {
  return Number(n || 0).toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

/** Fecha local en formato YYYY-MM-DD (sin desfase por zona horaria). */
export function localDateString(d: Date): string {
  const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return x.toISOString().slice(0, 10);
}

/** Convierte YYYY-MM-DD a Date al mediodía local (evita saltos de día por zona horaria). */
export function parseLocalDate(date: string): Date {
  return new Date(`${date}T12:00:00`);
}

/** Lunes 00:00 de la semana que contiene la fecha dada. */
export function weekStart(date: string | Date): Date {
  const d = typeof date === 'string' ? parseLocalDate(date) : new Date(date);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function escapeHtml(s: unknown): string {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

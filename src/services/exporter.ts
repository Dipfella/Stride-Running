/**
 * Exportación del historial a Excel (.xlsx) sin conexión: SheetJS va empaquetado en la app.
 * En Android/iOS el WebView no puede "descargar" archivos, así que se guarda en la caché de la app
 * y se abre la hoja de compartir del sistema (Guardar en Archivos, Drive, correo, WhatsApp...).
 */
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { buildExportRows, type RunRecord } from '../core/runs';
import { isNative } from '../platform/capacitor';

export const EXPORT_FILE_NAME = 'Stride_mis_entrenamientos.xlsx';

/** SheetJS se carga bajo demanda para que el arranque de la app sea más rápido. */
export async function buildWorkbook(runs: RunRecord[]) {
  const { utils } = await import('xlsx');
  const { rows, summary } = buildExportRows(runs);
  const wb = utils.book_new();
  const ws1 = utils.json_to_sheet(rows);
  const ws2 = utils.json_to_sheet(summary);
  ws1['!cols'] = [{ wch: 13 }, { wch: 28 }, { wch: 18 }, { wch: 15 }, { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 40 }];
  ws2['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 20 }, { wch: 16 }, { wch: 16 }];
  utils.book_append_sheet(wb, ws1, 'Entrenamientos');
  utils.book_append_sheet(wb, ws2, 'Resumen mensual');
  return wb;
}

/** Devuelve 'shared' | 'downloaded' | 'cancelled'. */
export async function exportRunsToExcel(runs: RunRecord[]): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const wb = await buildWorkbook(runs);
  const { write, writeFile } = await import('xlsx');
  if (!isNative) {
    writeFile(wb, EXPORT_FILE_NAME);
    return 'downloaded';
  }
  const base64 = write(wb, { type: 'base64', bookType: 'xlsx' }) as string;
  const { uri } = await Filesystem.writeFile({ path: EXPORT_FILE_NAME, data: base64, directory: Directory.Cache });
  try {
    await Share.share({ title: 'Stride · Mis entrenamientos', dialogTitle: 'Guardar o compartir Excel', files: [uri] });
    return 'shared';
  } catch (e) {
    if (/cancel/i.test(String((e as Error)?.message ?? e))) return 'cancelled';
    throw e;
  }
}

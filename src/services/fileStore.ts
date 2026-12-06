/**
 * Almacenamiento de archivos JSON.
 * - Nativo: archivos en el directorio privado de la app (Filesystem / Directory.Data). A diferencia de
 *   localStorage del WebView, iOS no los purga por falta de espacio y sobreviven a reinicios.
 * - Web: localStorage.
 * Cada escritura se hace dos veces (copia ".bak" y archivo principal) para que un cierre a mitad de una
 * escritura nunca deje los datos corruptos.
 */
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

export interface FileStore {
  read(name: string): Promise<string | null>;
  write(name: string, data: string): Promise<void>;
  remove(name: string): Promise<void>;
}

export class NativeFileStore implements FileStore {
  constructor(private readonly dir = 'stride') {}

  private path(name: string) {
    return `${this.dir}/${name}`;
  }

  private async readRaw(name: string): Promise<string | null> {
    try {
      const res = await Filesystem.readFile({ path: this.path(name), directory: Directory.Data, encoding: Encoding.UTF8 });
      return typeof res.data === 'string' ? res.data : null;
    } catch {
      return null;
    }
  }

  async read(name: string): Promise<string | null> {
    const main = await this.readRaw(name);
    if (main !== null && isValidJson(main)) return main;
    const backup = await this.readRaw(`${name}.bak`);
    return backup !== null && isValidJson(backup) ? backup : main;
  }

  async write(name: string, data: string): Promise<void> {
    const opts = { directory: Directory.Data, encoding: Encoding.UTF8, recursive: true } as const;
    await Filesystem.writeFile({ ...opts, path: this.path(`${name}.bak`), data });
    await Filesystem.writeFile({ ...opts, path: this.path(name), data });
  }

  async remove(name: string): Promise<void> {
    for (const n of [name, `${name}.bak`]) {
      try {
        await Filesystem.deleteFile({ path: this.path(n), directory: Directory.Data });
      } catch {
        /* no existe */
      }
    }
  }
}

export class LocalStorageFileStore implements FileStore {
  constructor(private readonly prefix = 'stride_file_') {}
  async read(name: string) {
    return localStorage.getItem(this.prefix + name);
  }
  async write(name: string, data: string) {
    localStorage.setItem(this.prefix + name, data);
  }
  async remove(name: string) {
    localStorage.removeItem(this.prefix + name);
  }
}

/** Implementación en memoria para pruebas. */
export class MemoryFileStore implements FileStore {
  files = new Map<string, string>();
  async read(name: string) {
    return this.files.get(name) ?? null;
  }
  async write(name: string, data: string) {
    this.files.set(name, data);
  }
  async remove(name: string) {
    this.files.delete(name);
  }
}

function isValidJson(s: string): boolean {
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
}

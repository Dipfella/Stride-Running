/**
 * Servicio de ubicación con una interfaz común:
 * - Android/iOS: plugin nativo @capacitor-community/background-geolocation.
 *   Android → Foreground Service de tipo "location" con notificación persistente (FusedLocationProvider).
 *   iOS → CLLocationManager con allowsBackgroundLocationUpdates y UIBackgroundModes=location.
 * - Navegador: navigator.geolocation (solo en primer plano), útil para desarrollo.
 */
import { registerPlugin } from '@capacitor/core';
import type { BackgroundGeolocationPlugin, CallbackError, Location } from '@capacitor-community/background-geolocation';
import type { LocationFix } from '../core/tracker';
import { isNative } from '../platform/capacitor';

export type LocationErrorKind = 'denied' | 'disabled' | 'unavailable' | 'timeout' | 'unsupported' | 'unknown';

export interface LocationError {
  kind: LocationErrorKind;
  message: string;
}

export interface LocationService {
  /** true si sigue registrando con la pantalla apagada / la app en segundo plano. */
  readonly supportsBackground: boolean;
  start(onFix: (fix: LocationFix) => void, onError: (err: LocationError) => void): Promise<void>;
  stop(): Promise<void>;
  readonly active: boolean;
  openSettings(): Promise<void>;
}

const MESSAGES: Record<LocationErrorKind, string> = {
  denied: 'Permiso de ubicación denegado. Actívalo en los ajustes de la app (ubicación precisa).',
  disabled: 'La ubicación del teléfono está desactivada. Actívala y vuelve a intentarlo.',
  unavailable: 'No se pudo obtener la ubicación. Comprueba que el GPS esté activado.',
  timeout: 'El GPS tardó demasiado en responder. Sigue intentando o revisa la señal.',
  unsupported: 'Este dispositivo no permite acceder al GPS.',
  unknown: 'No fue posible obtener la ubicación.',
};

export const locationError = (kind: LocationErrorKind, detail?: string): LocationError => ({
  kind,
  message: detail ? `${MESSAGES[kind]} (${detail})` : MESSAGES[kind],
});

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');

export class NativeLocationService implements LocationService {
  readonly supportsBackground = true;
  private watcherId: string | null = null;

  get active() {
    return this.watcherId !== null;
  }

  async start(onFix: (fix: LocationFix) => void, onError: (err: LocationError) => void): Promise<void> {
    if (this.watcherId) return;
    this.watcherId = await BackgroundGeolocation.addWatcher(
      {
        // Con backgroundMessage el plugin mantiene el registro en segundo plano en ambas plataformas.
        backgroundTitle: 'Stride · Carrera en curso',
        backgroundMessage: 'Registrando tu recorrido. Toca para volver a la app.',
        requestPermissions: true,
        stale: false,
        distanceFilter: 0,
      },
      (location?: Location, error?: CallbackError) => {
        if (error) {
          onError(mapNativeError(error));
          return;
        }
        if (!location) return;
        onFix({
          lat: location.latitude,
          lon: location.longitude,
          accuracy: location.accuracy ?? Infinity,
          time: location.time ?? Date.now(),
        });
      },
    );
  }

  async stop(): Promise<void> {
    const id = this.watcherId;
    this.watcherId = null;
    if (id) await BackgroundGeolocation.removeWatcher({ id });
  }

  async openSettings(): Promise<void> {
    await BackgroundGeolocation.openSettings();
  }
}

function mapNativeError(error: CallbackError): LocationError {
  if (error.code === 'NOT_AUTHORIZED') {
    return /disabled/i.test(error.message) ? locationError('disabled') : locationError('denied');
  }
  return locationError('unavailable', error.message);
}

export class WebLocationService implements LocationService {
  readonly supportsBackground = false;
  private watchId: number | null = null;

  get active() {
    return this.watchId !== null;
  }

  async start(onFix: (fix: LocationFix) => void, onError: (err: LocationError) => void): Promise<void> {
    if (!('geolocation' in navigator)) throw locationError('unsupported');
    if (!window.isSecureContext) throw locationError('unsupported', 'requiere HTTPS o localhost');
    if (this.watchId !== null) return;
    this.watchId = navigator.geolocation.watchPosition(
      (p) => onFix({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, time: p.timestamp || Date.now() }),
      (err) => onError(locationError(err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable')),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
    );
  }

  async stop(): Promise<void> {
    if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
  }

  async openSettings(): Promise<void> {
    /* no disponible en navegador */
  }
}

export function createLocationService(): LocationService {
  return isNative ? new NativeLocationService() : new WebLocationService();
}

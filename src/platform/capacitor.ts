/** Integración con Capacitor: detección de plataforma, barras del sistema, splash y ciclo de vida. */
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { App } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { LocalNotifications } from '@capacitor/local-notifications';

export const platform = Capacitor.getPlatform() as 'android' | 'ios' | 'web';
export const isNative = Capacitor.isNativePlatform();

export async function initPlatform(): Promise<void> {
  document.documentElement.dataset.platform = platform;
  if (!isNative) return;
  try {
    await SystemBars.setStyle({ style: SystemBarsStyle.Light });
  } catch {
    /* no crítico */
  }
}

export async function hideSplash(): Promise<void> {
  if (!isNative) return;
  try {
    await SplashScreen.hide({ fadeOutDuration: 250 });
  } catch {
    /* no crítico */
  }
}

/**
 * Android 13+ necesita POST_NOTIFICATIONS para mostrar la notificación del servicio de ubicación.
 * Si el usuario la rechaza el seguimiento sigue funcionando, pero la notificación no será visible.
 */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (platform !== 'android') return true;
  try {
    const status = await LocalNotifications.checkPermissions();
    if (status.display === 'granted') return true;
    if (status.display === 'denied') return false;
    const req = await LocalNotifications.requestPermissions();
    return req.display === 'granted';
  } catch {
    return false;
  }
}

export interface LifecycleHandlers {
  onPause(): void;
  onResume(): void;
  /** Devuelve true si consumió el botón atrás (p. ej. cerrar un modal). */
  onBack(): boolean;
  /** true mientras hay una carrera activa: el botón atrás minimiza en vez de cerrar la app. */
  isTracking(): boolean;
}

export function registerLifecycle(h: LifecycleHandlers): void {
  // En web, visibilitychange cubre cambio de pestaña y cierre.
  document.addEventListener('visibilitychange', () => (document.hidden ? h.onPause() : h.onResume()));
  window.addEventListener('pagehide', () => h.onPause());
  if (!isNative) return;
  App.addListener('pause', () => h.onPause());
  App.addListener('resume', () => h.onResume());
  App.addListener('backButton', () => {
    if (h.onBack()) return;
    // Cerrar la Activity detendría el servicio de ubicación: durante una carrera solo se minimiza.
    if (h.isTracking()) App.minimizeApp();
    else App.exitApp();
  });
}

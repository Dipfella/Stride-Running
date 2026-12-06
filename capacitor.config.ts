import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Configuración única de Capacitor para Android e iOS.
 * La interfaz y la lógica viven en `src/` y se compilan a `www/` con Vite.
 */
const config: CapacitorConfig = {
  appId: 'com.stride.running',
  appName: 'Stride Running',
  webDir: 'www',
  backgroundColor: '#f4f6f8',
  loggingBehavior: 'debug',
  android: {
    allowMixedContent: false,
  },
  ios: {
    // El contenido ocupa toda la pantalla; las áreas seguras se respetan desde CSS.
    contentInset: 'never',
    backgroundColor: '#f4f6f8',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 3000,
      launchAutoHide: false,
      backgroundColor: '#f4f6f8',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
      splashFullScreen: false,
      splashImmersive: false,
    },
    SystemBars: {
      // Android inyecta --safe-area-inset-* en el WebView (edge-to-edge en Android 15+).
      insetsHandling: 'css',
      style: 'LIGHT',
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_stride',
      iconColor: '#e85b35',
    },
  },
};

export default config;

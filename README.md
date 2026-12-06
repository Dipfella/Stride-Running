# Stride Running — Android + iOS (Capacitor)

Aplicación de running con registro manual, **seguimiento GPS en segundo plano**, historial, estadísticas,
gráficas y exportación a Excel. Una sola base de código (TypeScript + HTML + CSS) empaquetada con
**Capacitor 8.6** para Android e iOS.

## Funcionalidades

| Función | Dónde está |
|---|---|
| Registro manual, edición y eliminación | `src/ui/runForm.ts`, `src/ui/history.ts`, `src/app/activityStore.ts` |
| Seguimiento GPS: iniciar, pausar/reanudar, finalizar y guardar | `src/app/trackingController.ts`, `src/core/tracker.ts` |
| Distancia (Haversine), tiempo, ritmo por km, ruta | `src/core/tracker.ts`, `src/core/geo.ts` |
| GPS con pantalla apagada / en segundo plano | `src/services/location.ts` (plugin nativo) |
| Recuperación de carrera tras cierre o reinicio | `src/app/trackingController.ts` (`recover`) |
| Historial, búsqueda, ver ruta GPS guardada | `src/ui/history.ts`, `src/ui/charts.ts` |
| Estadísticas y gráfica semanal | `src/core/runs.ts`, `src/ui/charts.ts` |
| Exportar a Excel (sin internet) | `src/services/exporter.ts` |
| Persistencia local | `src/services/fileStore.ts`, `src/services/runRepository.ts` |

## Arquitectura

```
src/
  index.html, styles/app.css   Interfaz (diseño original + adaptación móvil)
  main.ts                      Punto de entrada: conecta UI, lógica y servicios
  core/                        Lógica de negocio pura (sin DOM ni Capacitor) → probada con Vitest
    format.ts  geo.ts  runs.ts  tracker.ts
  app/                         Gestión de actividades y orquestación de la carrera GPS
    activityStore.ts  trackingController.ts
  services/                    Persistencia, GPS y exportación (interfaces + implementación nativa/web)
    fileStore.ts  runRepository.ts  location.ts  exporter.ts
  platform/capacitor.ts        Integración con Capacitor (barras del sistema, splash, ciclo de vida, permisos)
  ui/                          Componentes de interfaz
android/                       Proyecto nativo Android (Gradle) — generado por Capacitor y configurado
ios/                           Proyecto nativo iOS (Xcode + Swift Package Manager)
tests/                         Pruebas unitarias
.github/workflows/             CI: APK Android e iOS
legacy/                        HTML original de referencia
```

### GPS en segundo plano

Se usa [`@capacitor-community/background-geolocation`](https://github.com/capacitor-community/background-geolocation)
(MIT, mantenido; compatible con Capacitor 8 y con Swift Package Manager). Se revisó su código nativo:

- **Android**: `Service` promovido a **Foreground Service** con `foregroundServiceType="location"` y
  **notificación persistente**, usando `FusedLocationProviderClient` con prioridad alta (1 s). Permisos:
  `ACCESS_FINE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION` y `POST_NOTIFICATIONS` (Android 13+,
  la app lo solicita antes de la primera carrera). El servicio se inicia mientras la app está visible, por eso
  **no** se pide `ACCESS_BACKGROUND_LOCATION` (que además exige revisión especial en Google Play).
- **iOS**: `CLLocationManager` con `allowsBackgroundLocationUpdates = true`,
  `pausesLocationUpdatesAutomatically = false`, indicador azul de ubicación en segundo plano y
  `UIBackgroundModes = location` en `Info.plist`, con los textos `NSLocationWhenInUseUsageDescription` y
  `NSLocationAlwaysAndWhenInUseUsageDescription`.

Robustez:
- El tiempo se calcula con marcas de reloj, no con temporizadores: es correcto aunque el WebView se congele.
- Se descartan lecturas imprecisas (> 45 m), ruido (< 3 m) y saltos imposibles (> 30 km/h), igual que la versión web.
- Sin señal GPS el tiempo sigue corriendo y la interfaz avisa; la distancia continúa al recuperar la señal.
- La carrera activa se guarda en disco cada 5 s y al pasar a segundo plano. Si el sistema mata la app, se cierra
  inesperadamente o el teléfono se reinicia, al abrir la app la carrera aparece **recuperada en pausa**
  (con su distancia y ruta) para reanudarla, guardarla o descartarla. El tiempo cuenta hasta el último punto guardado.
- Al pausar no se suma lo recorrido durante la pausa (la ruta se guarda por tramos).
- Durante una carrera, el botón Atrás de Android minimiza la app en lugar de cerrarla (cerrarla detendría el servicio).

**Límites reales** (no dependen de la app):
- Si el usuario **desliza la app para cerrarla** desde recientes, Android/iOS detienen el registro. La carrera
  se recupera en pausa al reabrir.
- Algunos fabricantes (Xiaomi, Huawei, Samsung con ahorro agresivo) matan servicios en segundo plano. Si ocurre:
  Ajustes → Batería → Stride → *Sin restricciones*.
- En Android 12+ el usuario debe conceder **ubicación precisa**; con ubicación aproximada las lecturas se descartan
  y la app muestra “Señal GPS débil”.

### Persistencia

`localStorage` no es fiable en móvil (iOS puede purgar los datos del WebView si falta espacio). Por eso:
- Los datos se guardan como JSON en el directorio privado de la app (`@capacitor/filesystem`, `Directory.Data`),
  con doble escritura (copia `.bak`) para que un cierre en mitad de una escritura no corrompa el historial.
- Las rutas GPS se guardan en un archivo por carrera; el historial queda ligero.
- Se mantiene una copia del historial en `localStorage` con la clave original (`stride_running_records_v1`), y
  los datos de la versión web se **migran automáticamente** en el primer arranque.
- Se eligió JSON sobre SQLite: el volumen (cientos de carreras) es pequeño, no requiere consultas y evita un
  plugin nativo pesado. Si en el futuro hay miles de carreras con rutas largas, `RunRepository` es el único
  punto a cambiar.
- **Nada se envía a servidores**: la app no hace peticiones de red con la ubicación.

## Desarrollo

Requisitos: **Node.js 22+**. No se necesita Android Studio ni Xcode para desarrollar la interfaz.

```powershell
npm install
npm run dev          # abre la app en el navegador (GPS solo en primer plano)
npm test             # pruebas unitarias
npm run check        # typecheck + pruebas + build
```

Tras cambiar código web, sincroniza los proyectos nativos:

```powershell
npm run sync
```

Iconos y pantalla de inicio: las fuentes están en `assets/` (generadas con `node scripts/generate-source-assets.mjs`).
Para regenerar todos los tamaños de Android e iOS: `npm run assets`.

## Android: generar el APK sin Android Studio

### Opción A — GitHub Actions (recomendada)

1. Crea un repositorio en GitHub y sube este proyecto:
   ```powershell
   git add -A
   git commit -m "Stride Running multiplataforma"
   git remote add origin https://github.com/TU_USUARIO/stride-running.git
   git push -u origin main
   ```
2. En GitHub → **Actions** → workflow **Android**: se ejecuta en cada push (o manualmente con *Run workflow*).
3. Al terminar, descarga el artifact **stride-running-debug-apk** (es un .zip con `app-debug.apk`).

### Opción B — En tu PC solo con herramientas de línea de comandos

Necesitas JDK 21 y el Android SDK (command-line tools, sin Android Studio). Con las variables
`JAVA_HOME` y `ANDROID_HOME` configuradas:

```powershell
npm run android:sync
cd android; .\gradlew.bat assembleDebug
```

El APK queda en `android\app\build\outputs\apk\debug\app-debug.apk`.

### Instalar el APK en el teléfono

1. Copia `app-debug.apk` al teléfono (cable, Drive, correo…) y ábrelo.
2. Permite *Instalar apps desconocidas* para la app con la que lo abres.
3. Abre Stride → **Iniciar GPS** → concede **ubicación precisa** (“Mientras se usa la app”) y **notificaciones**.
4. Prueba en exterior: inicia, apaga la pantalla, camina unos minutos, vuelve: la distancia debe haber aumentado
   y debe verse la notificación “Stride · Carrera en curso”.

O por USB con depuración activada: `adb install -r app-debug.apk`.

### APK / AAB release firmado

1. Crea una keystore (una sola vez; **guárdala**: sin ella no podrás publicar actualizaciones):
   ```powershell
   keytool -genkeypair -v -keystore stride-release.keystore -alias stride -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Conviértela a base64:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("stride-release.keystore")) | Set-Clipboard
   ```
3. En GitHub → Settings → Secrets and variables → Actions, crea:
   `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`stride`), `ANDROID_KEY_PASSWORD`.
4. El workflow generará además el artifact **stride-running-release** con `app-release.apk` y `app-release.aab`
   (el AAB es el formato para Google Play).

Localmente: define `STRIDE_KEYSTORE_FILE`, `STRIDE_KEYSTORE_PASSWORD`, `STRIDE_KEY_ALIAS`, `STRIDE_KEY_PASSWORD`
y ejecuta `.\gradlew.bat assembleRelease bundleRelease`.

## iOS

El proyecto iOS (`ios/App`) ya está configurado: Swift Package Manager, permisos de ubicación, modo de fondo
`location`, iconos, pantalla de inicio, orientación vertical en iPhone e identificador `com.stride.running`.

### Compilación de verificación (sin firma)

El workflow **iOS** compila la app para el simulador en un runner macOS en cada push. Esto valida que el
proyecto y los plugins compilan, pero **no produce un IPA instalable**.

### Instalar sin Mac y sin pagar (Sideloadly / AltStore)

1. El workflow **iOS** publica el artifact **stride-running-unsigned-ipa** (`Stride-Running-unsigned.ipa`).
2. En Windows instala **Sideloadly** (sideloadly.io) y **iTunes + iCloud** descargados desde la web de Apple
   (no la versión de Microsoft Store).
3. Conecta el iPhone por cable, arrastra el IPA a Sideloadly, escribe tu Apple ID y pulsa *Start*.
4. En el iPhone: *Ajustes → General → VPN y gestión de dispositivos → Confiar*, y activa
   *Ajustes → Privacidad y seguridad → Modo desarrollador*.

Con un Apple ID gratuito la firma **caduca a los 7 días**: vuelve a instalar con Sideloadly (los datos se
conservan) o usa AltStore, que la renueva automáticamente si el PC está encendido en la misma Wi-Fi.
El GPS en segundo plano funciona igual con esta firma.

### Subir el proyecto a otra cuenta de GitHub

```powershell
git config user.name "NOMBRE_DE_LA_OTRA_CUENTA"
git config user.email "correo-de-la-otra-cuenta@ejemplo.com"
git add -A
git commit -m "Stride Running multiplataforma"
git remote add origin https://OTRA_CUENTA@github.com/OTRA_CUENTA/stride-running.git
git push -u origin main
```

Poner `OTRA_CUENTA@` en la URL hace que el administrador de credenciales de Git pida iniciar sesión con esa
cuenta en vez de reutilizar la que ya tienes guardada. Los `git config` sin `--global` solo afectan a este proyecto.
Los runners macOS son gratuitos en repositorios **públicos**; en privados consumen minutos ×10 del plan gratuito.

### IPA instalable en un iPhone (cuenta Apple Developer)

Apple exige firma. Necesitas:
1. Cuenta de **Apple Developer** (99 USD/año). Con una cuenta gratuita solo se puede instalar desde Xcode en un
   Mac, con perfiles que caducan a los 7 días.
2. Registrar el App ID `com.stride.running` (o cambiar el identificador en Xcode/`capacitor.config.ts`
   si ya está ocupado). El modo de fondo de ubicación se declara en `Info.plist` y no requiere capacidades
   adicionales en el App ID.
3. Un **certificado** (Apple Development o Apple Distribution) exportado como `.p12` con contraseña.
4. Un **perfil de aprovisionamiento** para ese App ID (Development/Ad Hoc con el UDID de tu iPhone, o
   App Store para TestFlight).

Configura en GitHub → Secrets: `IOS_CERTIFICATE_P12_BASE64`, `IOS_CERTIFICATE_PASSWORD`,
`IOS_PROVISIONING_PROFILE_BASE64`, `IOS_TEAM_ID` y opcionalmente `IOS_EXPORT_METHOD`
(`development` por defecto; `ad-hoc` o `app-store-connect`). El job *IPA firmado* generará el artifact
**stride-running-ipa**.

Instalación: con perfil Development/Ad Hoc, instala el IPA con Apple Configurator, Xcode (Devices) o un
servicio de distribución; con App Store Connect, súbelo a **TestFlight**.

Con un Mac: `npm run ios:sync`, `npx cap open ios`, elige tu equipo en *Signing & Capabilities* y pulsa Run.

**Prueba en iPhone**: concede ubicación “Al usar la app” (iOS puede ofrecer luego “Permitir siempre”), inicia
una carrera, bloquea la pantalla y camina; debe verse el indicador azul de ubicación en la barra de estado.

## Estado de verificación (versión 2.0.0)

| Verificación | Resultado |
|---|---|
| `npm run typecheck` (TypeScript estricto) | ✅ sin errores |
| `npm test` (28 pruebas: lógica, tracker GPS, persistencia, recuperación) | ✅ todas pasan |
| `npm run build` | ✅ |
| Prueba en navegador (vista móvil 375 px y escritorio): migración de datos web, registro manual, edición, eliminación, búsqueda, GPS simulado, pausa, recuperación tras recarga, guardado con ruta, ver ruta, Excel | ✅ |
| `gradlew assembleDebug` en Windows (JDK 21, SDK 36, sin Android Studio) | ✅ APK debug generado |
| `gradlew assembleRelease bundleRelease` con keystore de prueba | ✅ APK/AAB firmados (`apksigner verify` OK) |
| Manifiesto final del APK (`aapt2`): servicio `foregroundServiceType=location`, no exportado, permisos | ✅ |
| Compilación iOS | ⚠️ No ejecutada: requiere macOS + Xcode. Configurada en el workflow **iOS** |
| GPS en segundo plano en un teléfono real (Android e iPhone) | ⚠️ No probado en dispositivo. La configuración sigue el diseño del plugin; hay que validarlo en exterior (ver “Instalar el APK”) |
| Workflows de GitHub Actions | ⚠️ YAML válido; no ejecutados (requieren subir el repositorio a GitHub) |

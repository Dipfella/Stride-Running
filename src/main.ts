/** Punto de entrada: conecta la interfaz con la lógica, los servicios y la plataforma. */
import './styles/app.css';
import { fmtKm, formatDuration, formatTime, LOCALE } from './core/format';
import { computeStats, weeklyTotals } from './core/runs';
import { ActivityStore } from './app/activityStore';
import { TrackingController } from './app/trackingController';
import { createLocationService, type LocationError } from './services/location';
import { LocalStorageFileStore, NativeFileStore } from './services/fileStore';
import { RunRepository } from './services/runRepository';
import { exportRunsToExcel } from './services/exporter';
import { ensureNotificationPermission, hideSplash, initPlatform, isNative, registerLifecycle } from './platform/capacitor';
import { $, showToast } from './ui/dom';
import { drawRoute, renderWeeklyChart } from './ui/charts';
import { bindHistory, renderHistory } from './ui/history';
import { RunForm } from './ui/runForm';
import { GpsPanel } from './ui/gpsPanel';

async function bootstrap() {
  await initPlatform();

  const repo = new RunRepository(isNative ? new NativeFileStore() : new LocalStorageFileStore());
  const store = new ActivityStore(repo);
  const tracking = new TrackingController(createLocationService(), repo, store, ensureNotificationPermission);

  // ---------- Encabezado y estadísticas ----------
  const today = new Date();
  $('todayLabel').textContent = today.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  function renderStats() {
    const s = computeStats(store.runs);
    $('totalKm').innerHTML = `${fmtKm(s.totalKm)} <small>km</small>`;
    $('monthKm').innerHTML = `${fmtKm(s.monthKm)} <small>km</small>`;
    $('runCount').textContent = String(s.count);
    $('avgPace').innerHTML = `${s.avgPaceSec !== null ? formatTime(s.avgPaceSec) : '--:--'} <small>/km</small>`;
    $('monthFoot').textContent = new Date().toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });
  }
  const renderChart = () => {
    $('weeklyTotal').textContent = renderWeeklyChart($<HTMLCanvasElement>('weeklyChart'), weeklyTotals(store.runs));
  };
  const searchInput = $<HTMLInputElement>('searchInput');
  const renderAll = () => {
    renderStats();
    renderChart();
    renderHistory($('historyBody'), store.runs, searchInput.value);
  };
  store.onChange(renderAll);
  searchInput.addEventListener('input', () => renderHistory($('historyBody'), store.runs, searchInput.value));

  // ---------- Formulario ----------
  const form = new RunForm(
    (id) => store.get(id),
    async (record, isEdit) => {
      try {
        await store.upsert(record);
        showToast(isEdit ? 'Carrera actualizada' : 'Carrera guardada');
      } catch {
        showToast('No se pudo guardar. Revisa el espacio disponible.');
        throw new Error('save failed');
      }
    },
    showToast,
  );
  $('newRunBtn').addEventListener('click', () => {
    form.reset();
    form.scrollIntoView();
  });

  // ---------- Eliminar ----------
  let deleteTarget: string | null = null;
  const closeModal = (id: string) => $(id).classList.remove('open');
  $('modalCancel').addEventListener('click', () => {
    closeModal('modal');
    deleteTarget = null;
  });
  $('modalDelete').addEventListener('click', async () => {
    const id = deleteTarget;
    closeModal('modal');
    deleteTarget = null;
    if (!id) return;
    try {
      await store.remove(id);
      if (form.editId === id) form.reset(false);
      showToast('Carrera eliminada');
    } catch {
      showToast('No se pudo eliminar la carrera');
    }
  });

  // ---------- Ver ruta ----------
  $('routeClose').addEventListener('click', () => closeModal('routeModal'));
  async function showRoute(id: string) {
    const run = store.get(id);
    if (!run) return;
    const points = await store.loadRoute(id);
    if (!points.length) return showToast('No se encontró la ruta de esta carrera');
    $('routeTitle').textContent = run.name;
    $('routeMeta').textContent = `${fmtKm(run.distance)} km · ${formatDuration(run.minutes * 60 + run.seconds)} · ${points.length} puntos`;
    $('routeModal').classList.add('open');
    requestAnimationFrame(() => drawRoute($<HTMLCanvasElement>('routeCanvas'), points));
  }

  bindHistory($('historyBody'), {
    edit: (id) => form.edit(id),
    remove: (id) => {
      deleteTarget = id;
      $('modal').classList.add('open');
    },
    route: (id) => void showRoute(id),
  });

  // ---------- Exportar ----------
  $('backupBtn').addEventListener('click', async () => {
    if (!store.runs.length) return showToast('Registra una carrera antes de exportar');
    try {
      const result = await exportRunsToExcel(store.runs);
      if (result === 'downloaded') showToast('Excel descargado');
      else if (result === 'shared') showToast('Excel listo');
    } catch {
      showToast('No se pudo exportar el Excel');
    }
  });

  // ---------- GPS ----------
  const onLocationError = (err: LocationError) =>
    gps.showError(err.message, isNative && (err.kind === 'denied' || err.kind === 'disabled'));
  const run = async (fn: () => Promise<unknown>) => {
    gps.clearError();
    try {
      await fn();
    } catch (e) {
      const err = e as Partial<LocationError> & Error;
      if (err?.kind) onLocationError(err as LocationError);
      else gps.showError(`No se pudo iniciar el GPS. ${err?.message ?? ''}`.trim(), isNative);
    }
  };
  const gps = new GpsPanel(tracking, {
    start: () =>
      void run(async () => {
        gps.setMessage(null);
        await tracking.start();
      }),
    pauseOrResume: () => void run(() => (tracking.tracker.state === 'paused' ? tracking.resume() : tracking.pause())),
    finish: () =>
      void run(async () => {
        try {
          const saved = await tracking.finish();
          if (!saved) {
            gps.showError('Recorrido demasiado corto para guardarlo. Corre al menos 50 metros y vuelve a finalizar.');
            return;
          }
          gps.setMessage('Carrera guardada');
          showToast(`Carrera GPS guardada · ${saved.run.distanceKm.toFixed(2)} km`);
        } catch {
          gps.showError('No se pudo guardar la carrera. Se conserva y podrás recuperarla al reabrir la app.');
        }
      }),
    discard: () => {
      if (!confirm('¿Descartar esta carrera? Se perderá el recorrido registrado.')) return;
      void run(async () => {
        await tracking.discard();
        showToast('Carrera descartada');
      });
    },
    openSettings: () => void createLocationService().openSettings().catch(() => undefined),
  });
  tracking.on({ change: () => gps.render(), error: onLocationError });

  // ---------- Ciclo de vida ----------
  registerLifecycle({
    onPause: () => void tracking.flush(),
    onResume: () => {
      gps.render();
      renderStats();
    },
    onBack: () => {
      for (const id of ['routeModal', 'modal']) {
        if ($(id).classList.contains('open')) {
          closeModal(id);
          return true;
        }
      }
      return false;
    },
    isTracking: () => tracking.tracker.isActive,
  });

  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      renderChart();
      gps.resize();
    }, 120);
  });

  // ---------- Arranque ----------
  try {
    await store.load();
  } catch {
    showToast('No se pudo leer el historial guardado');
  }
  renderAll();
  form.updatePace();
  const recovered = await tracking.recover();
  gps.render();
  if (recovered) showToast('Recuperamos tu carrera interrumpida');
  await hideSplash();
}

bootstrap().catch((e) => {
  console.error(e);
  void hideSplash();
});

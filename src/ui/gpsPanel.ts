/** Panel "GPS · Carrera en vivo" y barra flotante de carrera activa. */
import { formatTime } from '../core/format';
import type { TrackerState } from '../core/tracker';
import type { SignalStatus, TrackingController } from '../app/trackingController';
import { drawRoute } from './charts';
import { $ } from './dom';

export interface GpsPanelActions {
  start(): void;
  pauseOrResume(): void;
  finish(): void;
  discard(): void;
  openSettings(): void;
}

const STATE_LABEL: Record<TrackerState, string> = {
  idle: 'Listo para correr',
  running: 'Grabando recorrido',
  paused: 'Entrenamiento pausado',
  finished: 'Carrera guardada',
};

export class GpsPanel {
  private canvas = $<HTMLCanvasElement>('gpsCanvas');
  private drawnPoints = -1;
  private panelVisible = true;
  /** Estado mostrado tras finalizar (el tracker vuelve a 'finished' o 'idle'). */
  private message: string | null = null;

  constructor(private readonly ctrl: TrackingController, actions: GpsPanelActions) {
    $('gpsStart').addEventListener('click', actions.start);
    $('gpsPause').addEventListener('click', actions.pauseOrResume);
    $('gpsFinish').addEventListener('click', actions.finish);
    $('gpsDiscard').addEventListener('click', actions.discard);
    $('gpsSettings').addEventListener('click', actions.openSettings);
    $('liveBarPause').addEventListener('click', actions.pauseOrResume);
    $('liveBarOpen').addEventListener('click', () => $('gpsPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    $('gpsNote').textContent = ctrl.supportsBackground
      ? 'El registro continúa con la pantalla apagada o si cambias de app. En Android verás una notificación mientras corres.'
      : 'Permite el acceso a tu ubicación cuando el navegador lo solicite. Mantén esta página abierta mientras corres.';
    // La barra flotante solo aparece cuando el panel GPS no está en pantalla.
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        this.panelVisible = entry.isIntersecting;
        this.render();
      }, { threshold: 0.15 }).observe($('gpsPanel'));
    }
  }

  setMessage(msg: string | null) {
    this.message = msg;
    this.render();
  }

  showError(message: string, settings = false) {
    const el = $('gpsError');
    $('gpsErrorText').textContent = message;
    el.style.display = 'block';
    $('gpsSettings').hidden = !settings;
  }

  clearError() {
    $('gpsError').style.display = 'none';
  }

  resize() {
    this.drawnPoints = -1;
    this.render();
  }

  render() {
    const t = this.ctrl.tracker;
    const state = t.state;
    const active = t.isActive;
    $('gpsDot').classList.toggle('active', state === 'running');
    $('gpsPanel').classList.toggle('is-live', active);
    $<HTMLButtonElement>('gpsStart').disabled = active;
    $<HTMLButtonElement>('gpsPause').disabled = !active;
    $<HTMLButtonElement>('gpsFinish').disabled = !active;
    $('gpsPause').textContent = state === 'paused' ? '▶ Reanudar' : 'Ⅱ Pausar';
    $('gpsDiscard').hidden = state !== 'paused';

    const elapsed = formatTime(Math.floor(t.elapsedMs() / 1000));
    const km = (t.distanceMeters / 1000).toFixed(2);
    const pace = t.paceSecPerKm();
    const paceText = pace ? formatTime(pace) : '--:--';
    $('gpsDistance').innerHTML = `${km} <small>km</small>`;
    $('gpsElapsed').textContent = elapsed;
    $('gpsPace').innerHTML = `${paceText} <small>/km</small>`;
    $('gpsStatus').textContent = this.statusText(state, this.ctrl.signal());

    $('gpsRecovery').hidden = !(this.ctrl.recovered && state === 'paused');

    if (t.points.length !== this.drawnPoints) {
      this.drawnPoints = t.points.length;
      const drawn = drawRoute(this.canvas, t.points);
      $('gpsMapPlaceholder').style.display = drawn ? 'none' : 'grid';
    }

    // Barra flotante
    const bar = $('liveBar');
    const showBar = active && !this.panelVisible;
    bar.hidden = !showBar;
    document.body.classList.toggle('has-live-bar', showBar);
    if (showBar) {
      bar.classList.toggle('paused', state === 'paused');
      $('liveBarDistance').textContent = km;
      $('liveBarTime').textContent = elapsed;
      $('liveBarPace').textContent = paceText;
      $('liveBarPause').textContent = state === 'paused' ? '▶' : 'Ⅱ';
      $('liveBarPause').setAttribute('aria-label', state === 'paused' ? 'Reanudar' : 'Pausar');
    }
  }

  private statusText(state: TrackerState, signal: SignalStatus): string {
    if (state === 'running') {
      switch (signal.kind) {
        case 'searching':
          return 'Buscando señal GPS…';
        case 'lost':
          return `Sin señal GPS (${signal.seconds} s) · el tiempo sigue corriendo`;
        case 'weak':
          return 'Señal GPS débil, buscando mayor precisión';
        case 'ok':
          return `GPS conectado · precisión ±${Math.round(signal.accuracy)} m`;
        default:
          return STATE_LABEL.running;
      }
    }
    if (state === 'paused' && this.ctrl.recovered) return 'Carrera recuperada · en pausa';
    if ((state === 'idle' || state === 'finished') && this.message) return this.message;
    return STATE_LABEL[state];
  }
}

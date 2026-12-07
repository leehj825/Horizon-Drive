import type { Input, VirtualButton } from '../input/Input';

/** Distance from the pad edge the knob's centre may not cross: knob radius (30) + borders, so the knob stays inside the slider. */
const KNOB_TRAVEL = 34;

/** On-screen controls for phones/tablets (also forced with ?touch=1). */
export function setupTouch(input: Input): void {
  const root = document.getElementById('touch');
  if (!root) return;
  const forced = new URLSearchParams(location.search).has('touch');
  if (!forced && !matchMedia('(pointer: coarse)').matches) {
    // keyboard / gamepad: show the steering slider as a read-only indicator
    document.body.classList.add('steer-ind');
    root.hidden = false;
    return;
  }
  input.touch = true;
  root.hidden = false;
  document.body.classList.add('is-touch');
  // analog steering pad: how far the thumb is from the centre sets how hard the car turns (a light touch = a gentle turn)
  const pad = document.getElementById('steerpad');
  if (pad) {
    const knob = pad.querySelector<HTMLElement>('.knob')!;
    let id = -1;
    const set = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect();
      const k = r.width / pad.offsetWidth; // the pad may be scaled (settings)
      const v0 = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / ((pad.offsetWidth / 2 - KNOB_TRAVEL) * k)));
      let v = v0;
      knob.style.transform = `translateX(${v0 * (pad.offsetWidth / 2 - KNOB_TRAVEL)}px)`;
      const dz = 0.06;
      v = Math.abs(v) < dz ? 0 : Math.sign(v) * Math.pow((Math.abs(v) - dz) / (1 - dz), 1.35);
      input.setAnalog(v);
    };
    const end = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; input.setAnalog(null); knob.style.transform = 'translateX(0)'; pad.classList.remove('down'); };
    pad.addEventListener('pointerdown', (e) => { e.preventDefault(); id = e.pointerId; pad.setPointerCapture(id); pad.classList.add('down'); set(e); });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
  }
  root.querySelectorAll<HTMLElement>('[data-vbtn]').forEach((el) => {
    const name = el.dataset.vbtn as VirtualButton;
    const on = (e: Event) => { e.preventDefault(); input.setVirtual(name, true); el.classList.add('down'); };
    const off = (e: Event) => { e.preventDefault(); input.setVirtual(name, false); el.classList.remove('down'); };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
  });
}

/** Moves the steering slider's knob to the current steering (keyboard, gamepad or touch). */
export function updateSteerPad(steer: number): void {
  const pad = document.getElementById('steerpad');
  const knob = pad?.querySelector<HTMLElement>('.knob');
  if (!pad || !knob || pad.classList.contains('down')) return; // while touched, the thumb positions the knob
  const half = pad.offsetWidth / 2 - KNOB_TRAVEL;
  knob.style.transform = `translateX(${Math.max(-1, Math.min(1, steer)) * half}px)`;
}

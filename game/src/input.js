// input.js — keyboard and mouse controls. Arrow keys / WASD pitch and roll,
// W/S (and Shift/Ctrl) work the throttle, P pauses, R restarts, M mutes.
// Clicking the canvas grabs the mouse: pointer position steers pitch and
// roll until you click again or press Escape.

export function createInput(canvas, callbacks) {
  const keys = new Set();
  const input = {
    pitch: 0,        // -1..1, positive = pull up
    roll: 0,         // -1..1, positive = roll right
    throttleDelta: 0,
    mouseSteering: false,
    mousePitch: 0,
    mouseRoll: 0,
  };

  function recompute() {
    // Arrows pitch and roll; A/D roll too. W/S are throttle (see
    // throttleKeys), Shift/Ctrl also work the throttle.
    let pitch = 0, roll = 0;
    if (keys.has('ArrowUp')) pitch += 1;
    if (keys.has('ArrowDown')) pitch -= 1;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) roll -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) roll += 1;
    if (input.mouseSteering) {
      pitch = input.mousePitch;
      roll = input.mouseRoll;
    }
    input.pitch = Math.max(-1, Math.min(1, pitch));
    input.roll = Math.max(-1, Math.min(1, roll));
  }

  function throttleKeys() {
    let d = 0;
    if (keys.has('KeyW') || keys.has('ShiftLeft') || keys.has('ShiftRight')) d += 1;
    if (keys.has('KeyS') || keys.has('ControlLeft') || keys.has('ControlRight')) d -= 1;
    return d;
  }

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP') { callbacks.onPause(); return; }
    if (e.code === 'KeyR') { callbacks.onRestart(); return; }
    if (e.code === 'KeyM') { callbacks.onMute(); return; }
    if (e.code === 'Escape' && input.mouseSteering) {
      input.mouseSteering = false;
      recompute();
      return;
    }
    // W/S are throttle, not pitch: arrows pitch, A/D roll.
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault();
    }
    keys.add(e.code);
    recompute();
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    recompute();
  });
  window.addEventListener('blur', () => {
    keys.clear();
    recompute();
  });

  canvas.addEventListener('click', () => {
    if (!input.mouseSteering) {
      input.mouseSteering = true;
      callbacks.onMouseGrab(true);
    } else {
      input.mouseSteering = false;
      callbacks.onMouseGrab(false);
      recompute();
    }
  });
  window.addEventListener('mousemove', (e) => {
    if (!input.mouseSteering) return;
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = (e.clientY / window.innerHeight) * 2 - 1;
    input.mouseRoll = Math.max(-1, Math.min(1, nx * 1.4));
    input.mousePitch = Math.max(-1, Math.min(1, -ny * 1.4));
    recompute();
  });

  // Poll each frame: throttle is a held key, not an event.
  input.poll = () => {
    input.throttleDelta = throttleKeys() * 0.55;
    return input;
  };
  return input;
}

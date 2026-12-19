// flight.js — the flight model. An arcade model with real discipline in it:
// throttle sets the speed you can hold, the wing only flies above stall
// speed, banking turns the plane, climbing bleeds speed, the wind pushes you
// around, and the ground judges every landing by how hard and how flat you
// meet it. All distances in metres, speeds in m/s, angles in radians.

import * as THREE from 'three';

export const STALL_SPEED = 26;      // m/s — below this the wing quits
export const MAX_SPEED = 92;        // m/s at full throttle, level flight
export const REDLINE_SPEED = 84;    // m/s — past this the airframe suffers
export const GEAR_HEIGHT = 1.9;     // metres from ground to the fuselage
export const FUEL_DRAIN = 0.55;     // % per second at full throttle
export const FUEL_CAPACITY = 100;

export function createFlightState(homeStrip, seedHeightAt) {
  const groundY = seedHeightAt(homeStrip.x, homeStrip.z);
  return {
    pos: new THREE.Vector3(homeStrip.x, groundY + GEAR_HEIGHT, homeStrip.z + homeStrip.length / 2 - 40),
    yaw: 0,                 // 0 faces -Z (north), toward the far strip
    pitch: 0,
    roll: 0,
    speed: 0,
    throttle: 0,
    fuel: FUEL_CAPACITY,
    damage: 0,
    onGround: true,
    airborne: false,
    verticalSpeed: 0,
    stalled: false,
    engineOut: false,
    crashed: false,
    landed: false,
    wasAirborne: false,
    headingTarget: 0,       // used by the cinematic autopilot
    cruiseThrottle: 0.55,   // throttle the autopilot holds
    autopilot: false,
    time: 0,
  };
}

// Forward direction from yaw/pitch (roll does not change the flight path,
// it banks the wings and turns the heading).
export function forwardVector(state) {
  const cp = Math.cos(state.pitch);
  return new THREE.Vector3(
    Math.sin(state.yaw) * cp,
    Math.sin(state.pitch),
    -Math.cos(state.yaw) * cp
  );
}

function angleLerp(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function updateFlight(state, dt, input, env) {
  if (state.crashed) return;
  state.time += dt;
  const { heightAt, wind, strips, onEvent } = env;

  // --- Throttle and fuel ---
  if (input.throttleDelta) {
    state.throttle = Math.max(0, Math.min(1, state.throttle + input.throttleDelta * dt));
  }
  if (state.autopilot) state.throttle = state.cruiseThrottle;
  if (state.fuel <= 0) {
    state.fuel = 0;
    state.throttle = 0;
    if (!state.engineOut) { state.engineOut = true; onEvent('engine-out'); }
  } else if (!state.onGround || state.throttle > 0.05) {
    state.fuel = Math.max(0, state.fuel - state.throttle * FUEL_DRAIN * dt);
  }

  // --- Autopilot (screenshot staging + gentle hands-off flying) ---
  let pitchInput = input.pitch;
  let rollInput = input.roll;
  if (state.autopilot && !state.onGround) {
    pitchInput = (0.02 - state.pitch) * 1.2;
    const yawError = state.headingTarget - state.yaw;
    let wrapped = yawError;
    while (wrapped > Math.PI) wrapped -= Math.PI * 2;
    while (wrapped < -Math.PI) wrapped += Math.PI * 2;
    rollInput = Math.max(-1, Math.min(1, -wrapped * 1.4));
  }

  // --- Control authority grows with airspeed; near stall the nose drops ---
  const authority = Math.min(1, Math.max(0.12, state.speed / 45));
  const pitchRate = 0.85 * authority;
  const rollRate = 1.9 * authority;
  state.pitch += pitchInput * pitchRate * dt;
  state.roll += rollInput * rollRate * dt;
  // Gentle stability: the plane wants wings level and a trimmed pitch.
  state.roll += (0 - state.roll) * 0.45 * dt * (state.onGround ? 3 : 1);
  if (state.onGround) state.pitch += (0 - state.pitch) * 4 * dt;
  state.pitch = Math.max(-0.55, Math.min(0.55, state.pitch));
  state.roll = Math.max(-1.1, Math.min(1.1, state.roll));

  // --- Banked turn: roll turns the heading, faster when faster ---
  const turnRate = -state.roll * 0.55 * Math.min(1, state.speed / 40);
  state.yaw += turnRate * dt;

  // --- Speed: throttle pulls it up, drag and climbs pull it down ---
  const climbPenalty = Math.max(0, Math.sin(state.pitch)) * 22;
  const targetSpeed = state.throttle * MAX_SPEED - climbPenalty;
  // On the runway the engine must beat rolling drag, or the plane could
  // never reach rotation speed: ground drag is light, air drag is not a
  // factor here — the target-speed approach handles that.
  const accelRate = state.onGround ? 0.35 : 0.45;
  state.speed += (targetSpeed - state.speed) * accelRate * dt;
  if (state.speed < 0) state.speed = 0;

  // --- Stall: below stall speed the wing quits, the nose drops, you sink ---
  const wasStalled = state.stalled;
  state.stalled = !state.onGround && state.speed < STALL_SPEED;
  if (state.stalled) {
    state.pitch += (-0.3 - state.pitch) * 0.8 * dt;
    if (!wasStalled) onEvent('stall');
  }

  // --- Overspeed damage ---
  if (state.speed > REDLINE_SPEED) {
    state.damage += (state.speed - REDLINE_SPEED) * 0.9 * dt;
    if (state.damage >= 100) { crashPlane(state, 'The airframe came apart in the dive.', onEvent); return; }
  }

  // --- Move: forward flight plus wind drift plus stall sink ---
  const fwd = forwardVector(state);
  const vel = fwd.clone().multiplyScalar(state.speed);
  vel.x += wind.x; vel.z += wind.z;
  if (state.stalled) vel.y -= (STALL_SPEED - state.speed) * 0.55;
  state.verticalSpeed = vel.y;
  const prevY = state.pos.y;
  state.pos.addScaledVector(vel, dt);
  void prevY;

  // --- Ground contact ---
  const groundY = heightAt(state.pos.x, state.pos.z) + GEAR_HEIGHT;
  const nearStrip = strips.some((s) => {
    const dx = Math.abs(state.pos.x - s.x);
    const dz = Math.abs(state.pos.z - s.z);
    return dx < s.width / 2 + 30 && dz < s.length / 2 + 30;
  });

  if (state.onGround) {
    if (state.speed > STALL_SPEED + 2 && state.pitch > 0.06) {
      // Rotation speed with the nose up: she flies.
      state.onGround = false;
      state.airborne = true;
      state.wasAirborne = true;
      state.pos.y = groundY + 0.5;
      onEvent('takeoff');
    } else {
      // Rolling: stay glued to the ground, even over a drop in the terrain.
      // Rolling drag is light — the engine easily beats it at full throttle.
      state.pos.y = groundY;
      state.speed *= Math.max(0, 1 - 0.10 * dt);
      if (state.speed < 0.5 && state.throttle < 0.05) state.speed = 0;
      // Refuel only on a strip, parked or rolling slowly.
      if (nearStrip && state.speed < 12 && state.fuel < FUEL_CAPACITY) {
        state.fuel = Math.min(FUEL_CAPACITY, state.fuel + 22 * dt);
        if (state.fuel >= FUEL_CAPACITY) onEvent('refuelled');
      }
    }
  } else if (state.pos.y <= groundY) {
    // Touchdown: judge it by vertical speed, bank and attitude.
    state.pos.y = groundY;
    const vs = state.verticalSpeed;
    const banked = Math.abs(state.roll) > 0.35;
    const noseDown = state.pitch < -0.18;
    if (vs < -7.5 || (vs < -5 && (banked || noseDown)) || state.speed > 62) {
      crashPlane(state, vs < -7.5 ? 'You slammed into the ground.' : 'You came in too fast and too flat.', onEvent);
      return;
    }
    if (vs < -3.2 || banked || noseDown) {
      const hit = 8 + Math.abs(vs) * 2.5;
      state.damage = Math.min(100, state.damage + hit);
      onEvent('hard-landing', { damage: hit });
    } else {
      onEvent('touchdown', { onStrip: nearStrip });
    }
    state.onGround = true;
    state.airborne = false;
    state.pitch = 0;
    state.roll = 0;
    if (state.wasAirborne) {
      state.landed = true;
      onEvent('landed', { onStrip: nearStrip, speed: state.speed });
      state.wasAirborne = false;
    }
  }
  state.verticalSpeed = (state.pos.y - prevY) / Math.max(dt, 0.0001);
}

function crashPlane(state, message, onEvent) {
  state.crashed = true;
  state.damage = 100;
  onEvent('crash', { message });
}

// Helpers for the HUD: knots, feet, compass degrees.
export function speedKnots(state) { return state.speed * 1.94384; }
export function altitudeFeet(state, heightAt) {
  return (state.pos.y - heightAt(state.pos.x, state.pos.z)) * 3.28084;
}
export function headingDegrees(state) {
  // Yaw 0 faces -Z (north); yaw grows toward +X (east), so heading is yaw
  // in degrees, clockwise from north.
  const deg = (state.yaw * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

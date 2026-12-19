// main.js — boot and game loop for Skyline Runway. Builds the scene (sky,
// sun, valley, plane, rings), runs the fixed-step flight simulation, chases
// the plane with the camera, wires the HUD, missions, audio and screens, and
// stages deterministic screenshot scenes from ?shot=<name>.

import * as THREE from 'three';
import {
  buildTerrain, buildRingMesh, buildSky, ringPositions,
  HOME_STRIP, FAR_STRIP, heightAt,
} from './terrain.js';
import { buildAircraft, updatePropeller } from './aircraft.js';
import {
  createFlightState, updateFlight, forwardVector,
  speedKnots, altitudeFeet,
} from './flight.js';
import { createHud } from './hud.js';
import {
  createMissions, updateMissions, onRingPassed, onLanding, onCrash,
  missionTitle, missionText, missionProgress,
} from './missions.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';

const SEED = 1337;
const TIME_OF_DAY = {
  day: { top: 0x4f8fd0, horizon: 0xcfe4f2, sun: 0xfff2d8, sunIntensity: 1.7, fog: 0xd6e6f0, sunPos: [1200, 1800, 600] },
  dawn: { top: 0x5a6aa8, horizon: 0xf2b98a, sun: 0xffc98a, sunIntensity: 1.25, fog: 0xe8c9a8, sunPos: [-2200, 320, 1400] },
  golden: { top: 0x3f5a8a, horizon: 0xff9a4d, sun: 0xff8a3d, sunIntensity: 1.45, fog: 0xe8a06a, sunPos: [-2400, 380, -900] },
  late: { top: 0x44507a, horizon: 0xe88a5a, sun: 0xffb36a, sunIntensity: 1.35, fog: 0xe0a878, sunPos: [2000, 420, -1500] },
};

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xd6e6f0, 900, 6200);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 20000);
camera.position.set(0, 40, 340);

const hemi = new THREE.HemisphereLight(0xbfd9ee, 0x6a7a52, 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2d8, 1.7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -260;
sun.shadow.camera.right = 260;
sun.shadow.camera.top = 260;
sun.shadow.camera.bottom = -260;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 6000;
sun.shadow.bias = -0.0004;
scene.add(sun);
scene.add(sun.target);

let skyDome = null;
let sunDir = new THREE.Vector3(1200, 1800, 600).normalize();
function applyTimeOfDay(name) {
  const preset = TIME_OF_DAY[name] || TIME_OF_DAY.day;
  if (skyDome) scene.remove(skyDome);
  skyDome = buildSky(preset.top, preset.horizon);
  scene.add(skyDome);
  scene.fog.color.setHex(preset.fog);
  sun.color.setHex(preset.sun);
  sun.intensity = preset.sunIntensity;
  sunDir = new THREE.Vector3(preset.sunPos[0], preset.sunPos[1], preset.sunPos[2]).normalize();
}

applyTimeOfDay('day');
scene.add(buildTerrain(SEED));

// The plane.
const plane = buildAircraft();
scene.add(plane);
const propDisc = plane.userData.propDisc;

// The six rings.
const ringSpots = ringPositions(SEED);
const ringMeshes = ringSpots.map((pos, i) => {
  const mesh = buildRingMesh(pos, i);
  scene.add(mesh);
  return mesh;
});
const ringLastPassed = ringSpots.map(() => -10);

// Wind: a steady north-westerly with slow gusts, deterministic in time.
function windAt(time) {
  const gust = Math.sin(time * 0.35) * 1.6 + Math.sin(time * 0.83 + 1.7) * 1.1;
  const x = -3.2 + gust * 0.7;
  const z = 2.1 + gust * 0.4;
  const knots = Math.hypot(x, z) * 1.94384;
  const fromDeg = ((Math.atan2(-x, -z) * 180) / Math.PI + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const label = `${dirs[Math.round(fromDeg / 45) % 8]} ${Math.round(knots)} kt`;
  return { x, z, label };
}

// ---- Game state ----
const hud = createHud();
const audio = createAudio();
let flight = null;
let missions = null;
let gameState = 'title'; // 'title' | 'playing' | 'paused' | 'ended'
let mode = 'campaign';
let shotMode = null;
let cameraSnap = false;

const input = createInput(canvas, {
  onPause: () => {
    if (gameState === 'playing') pauseGame();
    else if (gameState === 'paused') resumeGame();
  },
  onRestart: () => { if (gameState !== 'title') startGame(mode); },
  onMute: () => {
    audio.setMuted(!audio.muted);
    hud.showToast(audio.muted ? 'Sound off' : 'Sound on');
  },
  onMouseGrab: (grabbed) => hud.showToast(grabbed ? 'Mouse steering on — move to steer, click to release' : 'Mouse steering off'),
});

function heightAtSeed(x, z) { return heightAt(x, z, SEED); }

function startGame(selectedMode, shot) {
  mode = selectedMode;
  flight = createFlightState(HOME_STRIP, heightAtSeed);
  missions = createMissions(mode, ringSpots.length);
  ringLastPassed.fill(-10);
  for (const mesh of ringMeshes) {
    mesh.children[0].material.emissiveIntensity = 0.7;
    mesh.children[0].material.color.setHex(0xff7a2f);
    mesh.scale.setScalar(1);
  }
  document.getElementById('title-screen').classList.add('hidden');
  document.getElementById('end-screen').classList.add('hidden');
  document.getElementById('pause-screen').classList.add('hidden');
  hud.show();
  hud.setMission(missionTitle(missions), missionText(missions), missionProgress(missions));
  audio.unlock();
  gameState = 'playing';
  cameraSnap = true;
  if (shot) stageShot(shot);
  else hud.showBanner(mode === 'campaign' ? 'MISSION 1 — TAKEOFF' : 'FREE FLIGHT');
}

function pauseGame() {
  gameState = 'paused';
  document.getElementById('pause-screen').classList.remove('hidden');
}
function resumeGame() {
  gameState = 'playing';
  document.getElementById('pause-screen').classList.add('hidden');
  audio.unlock();
}

function endGame(outcome) {
  gameState = 'ended';
  hud.hide();
  const kicker = document.getElementById('end-kicker');
  const title = document.getElementById('end-title');
  const text = document.getElementById('end-text');
  const stats = document.getElementById('end-stats');
  if (outcome === 'complete') {
    kicker.textContent = 'MISSION COMPLETE';
    title.textContent = 'DOWN SAFE';
  } else if (outcome === 'crash') {
    kicker.textContent = 'MISSION FAILED';
    title.textContent = 'SHE\'S DOWN';
  } else {
    kicker.textContent = 'MISSION FAILED';
    title.textContent = 'OUT OF FUEL';
  }
  text.textContent = missions.outcomeText;
  const totalSeconds = Math.floor(flight.time);
  const timeStr = `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
  stats.innerHTML = [
    `<div><b>SCORE</b><span>${missions.score}</span></div>`,
    `<div><b>TIME</b><span>${timeStr}</span></div>`,
    `<div><b>RINGS</b><span>${missions.ringsPassed} / ${missions.ringsTotal}</span></div>`,
    `<div><b>FUEL LEFT</b><span>${Math.round(flight.fuel)}%</span></div>`,
    `<div><b>AIRFRAME</b><span>${Math.round(flight.damage)}% damage</span></div>`,
  ].join('');
  document.getElementById('end-screen').classList.remove('hidden');
  audio.thud(outcome === 'crash');
}

// ---- Screenshot staging: ?shot=cover|rings|takeoff|landing ----
function stageShot(name) {
  shotMode = name;
  const farY = heightAtSeed(FAR_STRIP.x, FAR_STRIP.z);
  const homeY = heightAtSeed(HOME_STRIP.x, HOME_STRIP.z);
  if (name === 'cover') {
    applyTimeOfDay('golden');
    flight.pos.set(FAR_STRIP.x - 20, farY + 40, FAR_STRIP.z + 260);
    flight.yaw = 0.04; flight.pitch = -0.03; flight.roll = 0;
    flight.speed = 38; flight.throttle = 0.5; flight.fuel = 62;
    flight.autopilot = true; flight.headingTarget = 0; flight.cruiseThrottle = 0.5;
    missions.leg = 2;
    hud.setMission(missionTitle(missions), missionText(missions), missionProgress(missions));
  } else if (name === 'rings') {
    applyTimeOfDay('day');
    // Aim the plane straight at ring 3 from 180 m out, so the ring sits
    // dead ahead in frame.
    const target = ringSpots[2];
    const from = ringSpots[1];
    const dx = target.x - from.x, dz = target.z - from.z;
    const len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    flight.pos.set(target.x - ux * 180, target.y + 4, target.z - uz * 180);
    flight.yaw = Math.atan2(ux, -uz);
    flight.pitch = 0.0; flight.roll = 0;
    flight.speed = 46; flight.throttle = 0.62; flight.fuel = 78;
    flight.autopilot = true; flight.headingTarget = flight.yaw; flight.cruiseThrottle = 0.62;
    missions.leg = 1;
    missions.ringsPassed = 2;
    hud.setMission(missionTitle(missions), missionText(missions), missionProgress(missions));
  } else if (name === 'takeoff') {
    applyTimeOfDay('dawn');
    flight.pos.set(HOME_STRIP.x, homeY + 1.9, HOME_STRIP.z + HOME_STRIP.length / 2 - 40);
    flight.yaw = 0; flight.pitch = 0; flight.roll = 0;
    flight.speed = 0; flight.throttle = 0.3; flight.fuel = 100;
    flight.autopilot = false;
    missions.leg = 0;
    hud.setMission(missionTitle(missions), missionText(missions), missionProgress(missions));
  } else if (name === 'landing') {
    applyTimeOfDay('late');
    // Flaring over the strip: low, slow, gently sinking toward the numbers.
    flight.pos.set(FAR_STRIP.x + 15, farY + 10, FAR_STRIP.z + 200);
    flight.yaw = -0.03; flight.pitch = -0.02; flight.roll = 0;
    flight.speed = 30; flight.throttle = 0.25; flight.fuel = 24;
    flight.autopilot = true; flight.headingTarget = 0; flight.cruiseThrottle = 0.25;
    missions.leg = 2;
    missions.ringsPassed = 6;
    hud.setMission(missionTitle(missions), missionText(missions), missionProgress(missions));
  }
  flight.onGround = name === 'takeoff';
  cameraSnap = true;
}

// ---- Flight events ----
function handleFlightEvent(type, data = {}) {
  if (!flight || !missions) return;
  if (type === 'takeoff') {
    hud.showToast('Airborne — gear up, eyes on the valley');
    audio.beep(660, 0.15, 0.15);
  } else if (type === 'touchdown') {
    audio.thud(false);
  } else if (type === 'hard-landing') {
    audio.thud(true);
    hud.showToast(`Hard landing — airframe took ${Math.round(data.damage)}% damage`);
  } else if (type === 'landed') {
    const dx = Math.abs(flight.pos.x - FAR_STRIP.x);
    const dz = Math.abs(flight.pos.z - FAR_STRIP.z);
    const isFar = dx < FAR_STRIP.width / 2 + 30 && dz < FAR_STRIP.length / 2 + 30;
    const result = onLanding(missions, flight, data.onStrip, isFar, flight.verticalSpeed);
    if (result) {
      if (result.type === 'end') endGame('complete');
      else { hud.showBanner(result.title); hud.showToast(result.text); audio.ringChime(); }
    }
  } else if (type === 'crash') {
    const result = onCrash(missions, data.message);
    if (result) endGame('crash');
  } else if (type === 'stall') {
    hud.showToast('Stall — nose down, throttle up');
  } else if (type === 'engine-out') {
    hud.showBanner('ENGINE OUT — FUEL EMPTY', 3000);
  } else if (type === 'refuelled') {
    hud.showToast('Tanks full — ready when you are');
  }
}

// ---- Buttons ----
document.getElementById('btn-start').addEventListener('click', () => startGame('campaign'));
document.getElementById('btn-free').addEventListener('click', () => startGame('free'));
document.getElementById('btn-again').addEventListener('click', () => startGame(mode));
document.getElementById('btn-menu').addEventListener('click', () => {
  document.getElementById('end-screen').classList.add('hidden');
  document.getElementById('title-screen').classList.remove('hidden');
  hud.hide();
  gameState = 'title';
  flight = createFlightState(HOME_STRIP, heightAtSeed);
});
document.getElementById('btn-resume').addEventListener('click', resumeGame);
document.getElementById('btn-restart').addEventListener('click', () => {
  document.getElementById('pause-screen').classList.add('hidden');
  startGame(mode);
});
window.addEventListener('keydown', () => audio.unlock(), { once: true });

// ---- Shot param: start straight into a staged scene ----
const params = new URLSearchParams(window.location.search);
const shotParam = params.get('shot');
if (shotParam) {
  startGame('campaign', shotParam);
} else {
  flight = createFlightState(HOME_STRIP, heightAtSeed);
}

// ---- Camera ----
const camTarget = new THREE.Vector3();
function updateCamera(dt) {
  const fwd = forwardVector(flight);
  // On the ground the camera pulls back a little so the whole plane fits.
  const dist = flight.onGround ? 17.5 : 13.5;
  const height = flight.onGround ? 6.4 : 4.4;
  const desired = new THREE.Vector3(
    flight.pos.x - fwd.x * dist,
    flight.pos.y - fwd.y * dist + height,
    flight.pos.z - fwd.z * dist
  );
  if (gameState === 'title') {
    // Slow cinematic orbit around the parked plane on the title screen.
    const t = performance.now() / 1000;
    desired.set(
      flight.pos.x + Math.sin(t * 0.12) * 20,
      flight.pos.y + 6 + Math.sin(t * 0.07) * 2,
      flight.pos.z + Math.cos(t * 0.12) * 20
    );
    camera.position.lerp(desired, 1 - Math.pow(0.01, dt));
    camera.lookAt(flight.pos.x, flight.pos.y + 1, flight.pos.z);
    return;
  }
  if (cameraSnap) {
    camera.position.copy(desired);
    cameraSnap = false;
  } else {
    camera.position.lerp(desired, 1 - Math.pow(0.0005, dt));
  }
  camTarget.copy(flight.pos).addScaledVector(fwd, 12);
  camTarget.y += 1.2;
  camera.lookAt(camTarget);
  camera.rotateZ(-flight.roll * 0.28);
}

// ---- Main loop: fixed 60 Hz physics, render every frame ----
let lastTime = performance.now();
let accumulator = 0;
const STEP = 1 / 60;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  if (gameState === 'playing' && flight) {
    accumulator += dt;
    while (accumulator >= STEP) {
      accumulator -= STEP;
      const wind = windAt(flight.time);
      updateFlight(flight, STEP, input.poll(), {
        heightAt: heightAtSeed,
        wind,
        strips: [HOME_STRIP, FAR_STRIP],
        onEvent: handleFlightEvent,
      });
      // Ring checks.
      if (!missions.done) {
        for (let i = 0; i < ringSpots.length; i++) {
          if (flight.time - ringLastPassed[i] < 3) continue;
          if (flight.pos.distanceTo(ringSpots[i]) < 17) {
            ringLastPassed[i] = flight.time;
            const result = onRingPassed(missions, i, flight);
            if (result) {
              if (result.type === 'leg') { hud.showBanner(result.title); hud.showToast(result.text); }
              else { hud.showToast(result.title + ' — ' + result.text); }
              audio.ringChime();
            }
          }
        }
      }
      // Mission leg checks (takeoff climb, out of fuel).
      const missionEvent = updateMissions(missions, flight, heightAtSeed, FAR_STRIP);
      if (missionEvent) {
        if (missionEvent.type === 'leg') { hud.showBanner(missionEvent.title); hud.showToast(missionEvent.text); audio.ringChime(); }
        else if (missionEvent.type === 'end') endGame(missionEvent.outcome);
      }
      if (flight.crashed && gameState === 'playing') {
        // Crash already ends the game through the event; guard anyway.
        endGame('crash');
      }
    }
    // Ring visuals: the next ring glows and pulses, passed rings go quiet.
    const nextIndex = missions.mode === 'campaign' ? missions.ringsPassed : -1;
    for (let i = 0; i < ringMeshes.length; i++) {
      const mat = ringMeshes[i].children[0].material;
      if (i < missions.ringsPassed) {
        mat.emissiveIntensity = 0.08;
        mat.color.setHex(0x5a8a5a);
      } else if (i === nextIndex) {
        mat.emissiveIntensity = 1.4;
        mat.color.setHex(0xff7a2f);
        const pulse = 1 + Math.sin(now / 160) * 0.05;
        ringMeshes[i].scale.setScalar(pulse);
      } else {
        mat.emissiveIntensity = 0.7;
        mat.color.setHex(0xff7a2f);
        ringMeshes[i].scale.setScalar(1);
      }
    }
    // HUD + audio follow the flight.
    const wind = windAt(flight.time);
    hud.update(flight, heightAtSeed, missions.score, missions.ringsPassed, missions.ringsTotal, wind, dt);
    hud.showWarning(flight.stalled && !flight.onGround);
    hud.setMission(missionTitle(missions), missionText(missions), missionProgress(missions));
    audio.update(speedKnots(flight), flight.throttle, flight.onGround);
  }

  // Plane transform + prop, in every state (the title screen idles the prop).
  if (flight) {
    plane.position.copy(flight.pos);
    plane.rotation.order = 'YXZ';
    plane.rotation.y = flight.yaw;
    plane.rotation.x = flight.pitch;
    plane.rotation.z = -flight.roll;
    const rpm = gameState === 'title' ? 0.18 : flight.throttle;
    updatePropeller(plane, rpm, dt);
    // Sun shadow follows the plane, from the active time-of-day direction.
    sun.position.copy(flight.pos).addScaledVector(sunDir, 2200);
    sun.target.position.copy(flight.pos);
  }
  updateCamera(dt);
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// A small handle for automated play-testing (not part of the game itself).
window.__skyline = {
  get state() { return gameState; },
  get flight() { return flight; },
  get missions() { return missions; },
  start: (m) => startGame(m || 'campaign'),
};

requestAnimationFrame(frame);

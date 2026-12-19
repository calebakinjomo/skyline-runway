// hud.js — the instrument panel: airspeed, altitude, vertical speed and
// heading readouts, a scrolling compass strip, throttle / fuel / airframe
// gauges, a drawn artificial horizon, mission text, score and time, plus
// banners, toasts and the stall warning. All DOM except the horizon canvas.

import { speedKnots, altitudeFeet, headingDegrees } from './flight.js';

const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function createHud() {
  const el = (id) => document.getElementById(id);
  const hud = {
    root: el('hud'),
    speed: el('hud-speed'),
    alt: el('hud-alt'),
    vs: el('hud-vs'),
    hdg: el('hud-hdg'),
    thr: el('hud-thr'),
    fuel: el('hud-fuel'),
    dmg: el('hud-dmg'),
    wind: el('hud-wind'),
    gaugeThr: el('gauge-thr'),
    gaugeFuel: el('gauge-fuel'),
    gaugeDmg: el('gauge-dmg'),
    compassStrip: el('compass-strip'),
    missionTitle: el('mission-title'),
    missionText: el('mission-text'),
    missionProgress: el('mission-progress'),
    scoreVal: el('hud-score-val'),
    timeVal: el('hud-time'),
    ringsVal: el('hud-rings'),
    banner: el('hud-banner'),
    toast: el('hud-toast'),
    warning: el('hud-warning'),
    horizon: el('horizon'),
    bannerTimer: 0,
    toastTimer: 0,
  };
  hud.horizonCtx = hud.horizon.getContext('2d');

  // Build the compass strip once: repeating ticks every 15 degrees, with
  // cardinal labels. Headings wrap at 360, so labels use deg % 360.
  let stripHtml = '';
  for (let i = 0; i < 48; i++) {
    const deg = i * 15;
    const wrapped = deg % 360;
    const label = wrapped % 45 === 0 ? COMPASS_POINTS[(wrapped / 45) % 8] : String(wrapped).padStart(3, '0');
    stripHtml += `<span class="tick${wrapped % 45 === 0 ? '' : ' minor'}">${label}</span>`;
  }
  hud.compassStrip.innerHTML = stripHtml + stripHtml;

  hud.show = () => hud.root.classList.remove('hidden');
  hud.hide = () => hud.root.classList.add('hidden');

  hud.showBanner = (text, ms = 2200) => {
    hud.banner.textContent = text;
    hud.banner.classList.remove('hidden');
    hud.bannerTimer = ms;
  };
  hud.showToast = (text, ms = 2600) => {
    hud.toast.textContent = text;
    hud.toast.classList.remove('hidden');
    hud.toastTimer = ms;
  };
  hud.showWarning = (show) => hud.warning.classList.toggle('hidden', !show);

  hud.setMission = (title, text, progress) => {
    hud.missionTitle.textContent = title;
    hud.missionText.textContent = text;
    hud.missionProgress.textContent = progress || '';
  };

  function drawHorizon(state) {
    const ctx = hud.horizonCtx;
    const size = 180, cx = size / 2, cy = size / 2, r = size / 2 - 4;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    // Sky and ground, rotated by bank and shifted by pitch.
    ctx.translate(cx, cy);
    ctx.rotate(-state.roll);
    const pitchOffset = state.pitch * 160;
    ctx.fillStyle = '#7fb2e0';
    ctx.fillRect(-r - 4, -r - 4 - pitchOffset, size + 8, r + 4 + pitchOffset);
    ctx.fillStyle = '#8a6a44';
    ctx.fillRect(-r - 4, -pitchOffset, size + 8, r + 4 + pitchOffset);
    ctx.fillStyle = '#f4ead8';
    ctx.fillRect(-r - 4, -pitchOffset - 1.5, size + 8, 3);
    ctx.restore();
    // Fixed aircraft symbol: wings and centre dot, always level.
    ctx.strokeStyle = '#fdf6e3';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 52, cy); ctx.lineTo(cx - 16, cy);
    ctx.moveTo(cx + 16, cy); ctx.lineTo(cx + 52, cy);
    ctx.moveTo(cx, cy - 4); ctx.lineTo(cx, cy + 4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(244, 234, 216, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Pitch ladder ticks.
    ctx.fillStyle = 'rgba(253, 246, 227, 0.85)';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('10', cx - 62, cy - 26);
    ctx.fillText('10', cx + 62, cy + 30);
  }

  hud.update = (state, heightAt, score, ringsPassed, ringsTotal, wind, dt) => {
    const knots = speedKnots(state);
    const altFt = Math.max(0, altitudeFeet(state, heightAt));
    hud.speed.textContent = String(Math.round(knots));
    hud.alt.textContent = String(Math.round(altFt));
    const vsFpm = state.verticalSpeed * 196.85;
    hud.vs.textContent = (vsFpm >= 0 ? '+' : '') + String(Math.round(vsFpm));
    const hdg = headingDegrees(state);
    hud.hdg.textContent = String(Math.round(hdg)).padStart(3, '0') + '°';
    hud.thr.textContent = String(Math.round(state.throttle * 100));
    hud.fuel.textContent = String(Math.round(state.fuel));
    hud.dmg.textContent = String(Math.round(state.damage));
    hud.wind.textContent = wind.label;
    hud.gaugeThr.style.width = `${state.throttle * 100}%`;
    hud.gaugeFuel.style.width = `${state.fuel}%`;
    hud.gaugeFuel.classList.toggle('low', state.fuel < 25);
    hud.gaugeDmg.style.width = `${state.damage}%`;
    hud.gaugeDmg.classList.toggle('bad', state.damage > 50);
    // Compass: each tick is 56px wide and 15 degrees; centre the heading.
    const pxPerDeg = 56 / 15;
    const offset = 170 - (hdg * pxPerDeg + 56 * 24);
    hud.compassStrip.style.transform = `translateX(${offset}px)`;
    hud.scoreVal.textContent = String(score);
    const totalSeconds = Math.floor(state.time);
    hud.timeVal.textContent = `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
    hud.ringsVal.textContent = `${ringsPassed} / ${ringsTotal}`;
    drawHorizon(state);
    if (hud.bannerTimer > 0) {
      hud.bannerTimer -= dt * 1000;
      if (hud.bannerTimer <= 0) hud.banner.classList.add('hidden');
    }
    if (hud.toastTimer > 0) {
      hud.toastTimer -= dt * 1000;
      if (hud.toastTimer <= 0) hud.toast.classList.add('hidden');
    }
  };

  return hud;
}

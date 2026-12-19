// missions.js — the sortie: three legs in order, plus a free-flight mode.
// Leg 1, TAKEOFF: leave Alder Strip and climb past 300 ft.
// Leg 2, THE RINGS: thread all six valley rings in order.
// Leg 3, FARFIELD: land on the far strip before the fuel runs out.
// Scoring: rings pay 50, a strip landing pays by softness and fuel left,
// a field landing pays a little, and finishing fast pays a time bonus.

import { altitudeFeet } from './flight.js';

export const MISSION_DEFS = [
  {
    id: 'takeoff',
    title: 'MISSION 1 — TAKEOFF',
    text: 'Throttle up on Alder Strip, hold the nose up past 55 kt, and climb above 300 ft.',
    progress: () => 'Get airborne, then climb.',
  },
  {
    id: 'rings',
    title: 'MISSION 2 — THE RINGS',
    text: 'Thread the six orange rings down the valley, in order. The next ring glows brightest.',
    progress: (m) => `Ring ${m.ringsPassed + 1} of ${m.ringsTotal} next.`,
  },
  {
    id: 'land',
    title: 'MISSION 3 — FARFIELD',
    text: 'Put her down on Farfield Strip, on the far side of town. Soft and slow wins the bonus.',
    progress: () => 'Land on the far strip before the tanks run dry.',
  },
];

export function createMissions(mode, ringsTotal) {
  return {
    mode,                       // 'campaign' or 'free'
    leg: mode === 'campaign' ? 0 : -1,
    ringsPassed: 0,
    ringsTotal,
    score: 0,
    done: false,
    outcome: null,              // 'complete' | 'crash' | 'out-of-fuel'
    outcomeText: '',
    landingBonus: 0,
    startTime: 0,
    finishTime: 0,
  };
}

export function missionTitle(missions) {
  if (missions.mode === 'free') return 'FREE FLIGHT';
  if (missions.leg < 0 || missions.leg >= MISSION_DEFS.length) return 'FREE FLIGHT';
  return MISSION_DEFS[missions.leg].title;
}

export function missionText(missions) {
  if (missions.mode === 'free') return 'Fly the valley. Rings pay 50, strip landings pay by softness — refuel on any strip.';
  if (missions.leg < 0 || missions.leg >= MISSION_DEFS.length) return '';
  return MISSION_DEFS[missions.leg].text;
}

export function missionProgress(missions) {
  if (missions.mode === 'free') return `Rings ${missions.ringsPassed} / ${missions.ringsTotal} · land to refuel.`;
  if (missions.leg < 0 || missions.leg >= MISSION_DEFS.length) return '';
  return MISSION_DEFS[missions.leg].progress(missions);
}

// Called every frame; returns an event for main.js to announce, or null.
export function updateMissions(missions, state, heightAt, farStrip) {
  if (missions.done) return null;
  if (missions.mode === 'campaign' && missions.leg === 0) {
    if (state.airborne && altitudeFeet(state, heightAt) > 300) {
      missions.leg = 1;
      missions.score += 100;
      return { type: 'leg', title: 'AIRBORNE — +100', text: 'Leg 1 clear. The rings are waiting down the valley.' };
    }
  }
  if (missions.mode === 'campaign' && missions.leg === 2) {
    if (state.fuel <= 0 && !state.onGround) {
      missions.done = true;
      missions.outcome = 'out-of-fuel';
      missions.outcomeText = 'The engine quit over the valley and the tanks are dry.';
      return { type: 'end', outcome: 'out-of-fuel' };
    }
  }
  return null;
}

// A ring was flown through: only the next ring in order counts in campaign;
// in free flight every ring counts, once each per pass.
export function onRingPassed(missions, index, state) {
  if (missions.done) return null;
  const inOrder = index === missions.ringsPassed;
  if (missions.mode === 'campaign' && missions.leg !== 1) {
    // Rings flown out of sequence still pay a little, but do not advance.
    missions.score += 10;
    return { type: 'ring-early', title: 'RING +10', text: 'That ring was out of order — the leg wants them in sequence.' };
  }
  if (missions.mode === 'campaign' && !inOrder) {
    missions.score += 10;
    return { type: 'ring-early', title: 'RING +10', text: 'Out of order — fly the glowing ring next.' };
  }
  missions.ringsPassed += 1;
  missions.score += 50;
  if (missions.mode === 'campaign' && missions.ringsPassed >= missions.ringsTotal) {
    missions.leg = 2;
    return { type: 'leg', title: 'ALL RINGS — +50', text: 'Leg 2 clear. Now bring her home to Farfield Strip.' };
  }
  return {
    type: 'ring',
    title: `RING ${missions.ringsPassed} / ${missions.ringsTotal} — +50`,
    text: missions.mode === 'campaign' ? 'Next ring is glowing.' : 'Nice flying.',
  };
}

// A landing happened; judge where and how it ended.
export function onLanding(missions, state, landedOnStrip, isFarStrip, verticalSpeed) {
  if (missions.done) return null;
  const soft = Math.abs(verticalSpeed) < 2.2;
  const bonus = landedOnStrip ? (soft ? 150 : 80) + Math.round(state.fuel * 0.8) : 25;
  missions.score += bonus;
  missions.landingBonus = bonus;
  if (missions.mode === 'campaign' && missions.leg === 2 && isFarStrip && landedOnStrip) {
    missions.done = true;
    missions.outcome = 'complete';
    missions.finishTime = state.time;
    const timeBonus = Math.max(0, 480 - Math.floor(state.time)) * 1;
    missions.score += timeBonus;
    missions.outcomeText = `Down safe on Farfield with ${Math.round(state.fuel)}% fuel left. ` +
      `Landing bonus ${bonus}, time bonus ${timeBonus}.`;
    return { type: 'end', outcome: 'complete' };
  }
  if (landedOnStrip) {
    return { type: 'landed-strip', title: `LANDED — +${bonus}`, text: 'Fuel topped up. Throttle up and go again.' };
  }
  return { type: 'landed-field', title: `FIELD LANDING — +${bonus}`, text: 'Rough ground, but she is in one piece. Find a strip to refuel.' };
}

export function onCrash(missions, message) {
  if (missions.done) return null;
  missions.done = true;
  missions.outcome = 'crash';
  missions.outcomeText = message;
  return { type: 'end', outcome: 'crash' };
}

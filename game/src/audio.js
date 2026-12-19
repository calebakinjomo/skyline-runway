// audio.js — every sound is synthesised with WebAudio: a low engine hum
// whose pitch follows RPM, wind noise that grows with airspeed, and short
// beeps and thuds for events. No audio files, nothing loaded over the wire.

export function createAudio() {
  const audio = {
    ctx: null,
    master: null,
    engineOsc: null,
    engineOsc2: null,
    engineGain: null,
    windSource: null,
    windFilter: null,
    windGain: null,
    muted: false,
    started: false,
  };

  function ensureContext() {
    if (audio.ctx) return true;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      audio.ctx = new Ctx();
      audio.master = audio.ctx.createGain();
      audio.master.gain.value = audio.muted ? 0 : 0.5;
      audio.master.connect(audio.ctx.destination);

      // Engine: two detuned sawtooths through a low-pass, the classic drone.
      audio.engineOsc = audio.ctx.createOscillator();
      audio.engineOsc.type = 'sawtooth';
      audio.engineOsc.frequency.value = 55;
      audio.engineOsc2 = audio.ctx.createOscillator();
      audio.engineOsc2.type = 'sawtooth';
      audio.engineOsc2.frequency.value = 55 * 1.5 + 2;
      const engineFilter = audio.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;
      audio.engineGain = audio.ctx.createGain();
      audio.engineGain.gain.value = 0;
      audio.engineOsc.connect(engineFilter);
      audio.engineOsc2.connect(engineFilter);
      engineFilter.connect(audio.engineGain);
      audio.engineGain.connect(audio.master);
      audio.engineOsc.start();
      audio.engineOsc2.start();

      // Wind: looped white noise through a band-pass that opens with speed.
      const noiseLen = audio.ctx.sampleRate * 2;
      const noiseBuf = audio.ctx.createBuffer(1, noiseLen, audio.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
      audio.windSource = audio.ctx.createBufferSource();
      audio.windSource.buffer = noiseBuf;
      audio.windSource.loop = true;
      audio.windFilter = audio.ctx.createBiquadFilter();
      audio.windFilter.type = 'bandpass';
      audio.windFilter.frequency.value = 500;
      audio.windFilter.Q.value = 0.6;
      audio.windGain = audio.ctx.createGain();
      audio.windGain.gain.value = 0;
      audio.windSource.connect(audio.windFilter);
      audio.windFilter.connect(audio.windGain);
      audio.windGain.connect(audio.master);
      audio.windSource.start();
      audio.started = true;
      return true;
    } catch {
      return false;
    }
  }

  // Call from any user gesture (button click, key press) to unlock audio.
  audio.unlock = () => {
    if (ensureContext() && audio.ctx.state === 'suspended') audio.ctx.resume();
  };

  // Called every frame with the flight state; the hum and wind follow it.
  audio.update = (speed, throttle, onGround) => {
    if (!audio.started || audio.muted) return;
    const t = audio.ctx.currentTime;
    const rpm = 0.25 + throttle * 0.75;
    const freq = 42 + rpm * 62 + speed * 0.35;
    audio.engineOsc.frequency.setTargetAtTime(freq, t, 0.1);
    audio.engineOsc2.frequency.setTargetAtTime(freq * 1.5 + 3, t, 0.1);
    const engineLevel = onGround && throttle < 0.05 ? 0.015 : 0.05 + throttle * 0.1;
    audio.engineGain.gain.setTargetAtTime(engineLevel, t, 0.15);
    const windLevel = Math.min(0.22, (speed / 92) * 0.22);
    audio.windGain.gain.setTargetAtTime(windLevel, t, 0.2);
    audio.windFilter.frequency.setTargetAtTime(320 + speed * 9, t, 0.2);
  };

  audio.beep = (freq = 880, dur = 0.12, vol = 0.18) => {
    if (!audio.started || audio.muted) return;
    const t = audio.ctx.currentTime;
    const osc = audio.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const gain = audio.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(audio.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  };

  audio.ringChime = () => {
    audio.beep(880, 0.14, 0.2);
    setTimeout(() => audio.beep(1318, 0.2, 0.2), 90);
  };

  audio.thud = (hard = false) => {
    if (!audio.started || audio.muted) return;
    const t = audio.ctx.currentTime;
    const osc = audio.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(hard ? 90 : 70, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.25);
    const gain = audio.ctx.createGain();
    gain.gain.setValueAtTime(hard ? 0.5 : 0.3, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(gain);
    gain.connect(audio.master);
    osc.start(t);
    osc.stop(t + 0.32);
  };

  audio.setMuted = (muted) => {
    audio.muted = muted;
    if (audio.master) audio.master.gain.value = muted ? 0 : 0.5;
  };

  return audio;
}

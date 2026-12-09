// Procedural WebAudio sound engine for Substrata: Mount Aegis
// Pure ES module, zero external dependencies.

export function createAudioEngine() {
  let ctx = null;
  let enabled = false;
  let noiseBuffer = null;

  function ensureContext() {
    if (!enabled) return null;
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!noiseBuffer && ctx) {
      const length = Math.floor(ctx.sampleRate * 1.0);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
      noiseBuffer = buffer;
    }
    return ctx;
  }

  function playTone(audioCtx, {
    type = "sine",
    freqStart = 440,
    freqEnd = 440,
    duration = 0.12,
    delay = 0,
    gainPeak = 0.12,
    attack = 0.008
  }) {
    const now = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playNoise(audioCtx, {
    filterType = "lowpass",
    freqStart = 800,
    freqEnd = 200,
    q = 1.2,
    duration = 0.25,
    delay = 0,
    gainPeak = 0.12
  }) {
    if (!noiseBuffer) return;
    const now = audioCtx.currentTime + delay;
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = audioCtx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, now);
    filter.frequency.setValueAtTime(Math.max(40, freqStart), now);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    }

    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(audioCtx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  const engine = {
    get enabled() {
      return enabled;
    },
    set enabled(val) {
      engine.setEnabled(Boolean(val));
    },

    setEnabled(bool) {
      enabled = Boolean(bool);
      if (enabled) {
        ensureContext();
      }
      return enabled;
    },

    playClick() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      playTone(audioCtx, {
        type: "triangle",
        freqStart: 880,
        freqEnd: 520,
        duration: 0.045,
        gainPeak: 0.06,
        attack: 0.003
      });
    },

    playExcavate() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      playNoise(audioCtx, {
        filterType: "lowpass",
        freqStart: 620,
        freqEnd: 110,
        q: 1.4,
        duration: 0.36,
        gainPeak: 0.16
      });
      playTone(audioCtx, {
        type: "triangle",
        freqStart: 125,
        freqEnd: 44,
        duration: 0.28,
        gainPeak: 0.15,
        attack: 0.006
      });
      playNoise(audioCtx, {
        filterType: "bandpass",
        freqStart: 1400,
        freqEnd: 700,
        q: 2.2,
        duration: 0.18,
        delay: 0.08,
        gainPeak: 0.06
      });
    },

    playBuild() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      playNoise(audioCtx, {
        filterType: "bandpass",
        freqStart: 950,
        freqEnd: 420,
        q: 1.8,
        duration: 0.14,
        gainPeak: 0.07
      });
      playTone(audioCtx, {
        type: "sawtooth",
        freqStart: 196,
        freqEnd: 294,
        duration: 0.15,
        delay: 0.04,
        gainPeak: 0.07
      });
      playTone(audioCtx, {
        type: "triangle",
        freqStart: 392,
        freqEnd: 392,
        duration: 0.16,
        delay: 0.11,
        gainPeak: 0.09
      });
    },

    playUpgrade() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      const notes = [330, 440, 554.37, 659.25];
      notes.forEach((freq, idx) => {
        playTone(audioCtx, {
          type: "triangle",
          freqStart: freq,
          freqEnd: freq * 1.01,
          duration: 0.18,
          delay: idx * 0.065,
          gainPeak: 0.08
        });
      });
    },

    playHarvest() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      playTone(audioCtx, {
        type: "sine",
        freqStart: 587.33,
        freqEnd: 620,
        duration: 0.14,
        gainPeak: 0.09
      });
      playTone(audioCtx, {
        type: "sine",
        freqStart: 880,
        freqEnd: 920,
        duration: 0.22,
        delay: 0.065,
        gainPeak: 0.085
      });
    },

    playElevator() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      playTone(audioCtx, {
        type: "sine",
        freqStart: 155,
        freqEnd: 225,
        duration: 0.22,
        gainPeak: 0.055,
        attack: 0.03
      });
      playTone(audioCtx, {
        type: "triangle",
        freqStart: 310,
        freqEnd: 260,
        duration: 0.16,
        delay: 0.06,
        gainPeak: 0.03
      });
    },

    playAlert() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      for (let i = 0; i < 2; i += 1) {
        const offset = i * 0.19;
        playTone(audioCtx, {
          type: "sawtooth",
          freqStart: 520,
          freqEnd: 380,
          duration: 0.14,
          delay: offset,
          gainPeak: 0.075
        });
      }
    },

    playVictory() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      const chord = [261.63, 329.63, 392.0, 493.88, 523.25, 659.25];
      chord.forEach((freq, idx) => {
        playTone(audioCtx, {
          type: idx < 3 ? "triangle" : "sine",
          freqStart: freq,
          freqEnd: freq,
          duration: 0.75,
          delay: idx * 0.08,
          gainPeak: 0.075,
          attack: 0.02
        });
      });
    }
  };

  return engine;
}

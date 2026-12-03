(function (global) {
  'use strict';

  /**
   * Acoustic/organic procedural Web Audio API synthesizer for Trocaletra.
   * Generates warm, mobile-audible wood/tile clicks and marimba/kalimba/harp tones
   * with a protective limiter, zero external audio assets, and safe first-gesture unlock.
   */

  let enabled = true;
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let outputBus = null;
  let noiseBuffer = null;
  let unlocked = false;
  let listenersAttached = false;

  function getAudioContextCtor() {
    try {
      if (typeof window !== 'undefined') {
        return window.AudioContext || window.webkitAudioContext || null;
      }
      if (typeof globalThis !== 'undefined') {
        return globalThis.AudioContext || globalThis.webkitAudioContext || null;
      }
    } catch (_err) {
      return null;
    }
    return null;
  }

  function buildNoiseBuffer(audioCtx) {
    if (noiseBuffer && noiseBuffer.sampleRate === audioCtx.sampleRate) {
      return noiseBuffer;
    }
    try {
      const length = Math.max(1, Math.floor(audioCtx.sampleRate * 0.08));
      const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
      const data = buffer.getChannelData(0);
      let prev = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        prev = prev * 0.35 + white * 0.65;
        data[i] = prev;
      }
      noiseBuffer = buffer;
      return noiseBuffer;
    } catch (_err) {
      return null;
    }
  }

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return null;

    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(enabled ? 1.0 : 0, ctx.currentTime);
      masterGain.connect(ctx.destination);

      if (typeof ctx.createDynamicsCompressor === 'function') {
        compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-6, ctx.currentTime);
        compressor.knee.setValueAtTime(10, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.002, ctx.currentTime);
        compressor.release.setValueAtTime(0.1, ctx.currentTime);
        compressor.connect(masterGain);
        outputBus = compressor;
      } else {
        outputBus = masterGain;
      }
    } catch (_err) {
      ctx = null;
      masterGain = null;
      compressor = null;
      outputBus = null;
      return null;
    }
    return ctx;
  }

  function unlock() {
    if (!enabled) return false;
    const audioCtx = ensureContext();
    if (!audioCtx) return false;

    try {
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        const res = audioCtx.resume();
        if (res && typeof res.catch === 'function') {
          res.catch(function () {});
        }
      }
      if (!unlocked) {
        const buffer = audioCtx.createBuffer(1, 1, audioCtx.sampleRate || 22050);
        const src = audioCtx.createBufferSource();
        src.buffer = buffer;
        src.connect(audioCtx.destination);
        if (typeof src.start === 'function') {
          src.start(0);
        }
        unlocked = true;
      }
      return true;
    } catch (_err) {
      return false;
    }
  }

  function detachUnlockListeners() {
    if (!listenersAttached || typeof document === 'undefined' || !document.removeEventListener) return;
    document.removeEventListener('pointerdown', handleFirstGesture, true);
    document.removeEventListener('touchstart', handleFirstGesture, true);
    document.removeEventListener('keydown', handleFirstGesture, true);
    listenersAttached = false;
  }

  function handleFirstGesture() {
    if (enabled) {
      unlock();
      if (unlocked) {
        detachUnlockListeners();
      }
    }
  }

  function attachUnlockListeners() {
    if (listenersAttached || typeof document === 'undefined' || !document.addEventListener) return;
    listenersAttached = true;
    document.addEventListener('pointerdown', handleFirstGesture, { capture: true, passive: true });
    document.addEventListener('touchstart', handleFirstGesture, { capture: true, passive: true });
    document.addEventListener('keydown', handleFirstGesture, { capture: true, passive: true });
  }

  attachUnlockListeners();

  function prepareForSound() {
    if (!enabled) return null;
    const audioCtx = ensureContext();
    if (!audioCtx || !outputBus) return null;
    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      try {
        const res = audioCtx.resume();
        if (res && typeof res.catch === 'function') {
          res.catch(function () {});
        }
      } catch (_err) {
        // Ignore resume errors
      }
    }
    return audioCtx;
  }

  /**
   * Tactile wood/tile click using a wider bandpass-filtered micro noise burst
   * layered with a warm low sine body.
   */
  function playWoodClick(audioCtx, opts) {
    const startTime = audioCtx.currentTime + (opts.delay || 0);
    const duration = opts.duration || 0.04;

    const nBuf = buildNoiseBuffer(audioCtx);
    if (nBuf) {
      const noiseSrc = audioCtx.createBufferSource();
      noiseSrc.buffer = nBuf;

      const bandpass = audioCtx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.setValueAtTime(opts.bandFreq || 1450, startTime);
      bandpass.Q.setValueAtTime(opts.bandQ || 1.4, startTime);

      const noiseGain = audioCtx.createGain();
      const peakNoise = Math.max(0.001, opts.noiseGain || 0.48);
      noiseGain.gain.setValueAtTime(0.0001, startTime);
      noiseGain.gain.linearRampToValueAtTime(peakNoise, startTime + 0.002);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      noiseSrc.connect(bandpass);
      bandpass.connect(noiseGain);
      noiseGain.connect(outputBus);

      noiseSrc.start(startTime);
      noiseSrc.stop(startTime + duration + 0.01);
    }

    if (opts.bodyFreqStart) {
      const osc = audioCtx.createOscillator();
      const bodyGain = audioCtx.createGain();
      const peakBody = Math.max(0.001, opts.bodyGain || 0.36);

      osc.type = 'sine';
      osc.frequency.setValueAtTime(opts.bodyFreqStart, startTime);
      if (opts.bodyFreqEnd && opts.bodyFreqEnd !== opts.bodyFreqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.bodyFreqEnd), startTime + duration);
      }

      bodyGain.gain.setValueAtTime(0.0001, startTime);
      bodyGain.gain.linearRampToValueAtTime(peakBody, startTime + 0.002);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(bodyGain);
      bodyGain.connect(outputBus);

      osc.start(startTime);
      osc.stop(startTime + duration + 0.01);
    }
  }

  /**
   * Warm marimba/kalimba note: sine fundamental + 2nd harmonic (22%) + gentle 3rd harmonic (6%)
   * routed through a warm lowpass filter with 4ms attack, ~16ms hold, and natural decay.
   */
  function playMarimbaNote(audioCtx, opts) {
    const startTime = audioCtx.currentTime + (opts.delay || 0);
    const duration = Math.max(0.06, opts.duration || 0.26);
    const peakGain = Math.max(0.001, opts.gain || 0.4);
    const cutoff = opts.cutoff || 2800;
    const attackEnd = startTime + 0.004;
    const holdEnd = Math.min(startTime + duration - 0.01, attackEnd + 0.016);

    const fundOsc = audioCtx.createOscillator();
    const harm2Osc = audioCtx.createOscillator();
    const harm2Mix = audioCtx.createGain();
    const harm3Osc = audioCtx.createOscillator();
    const harm3Mix = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();
    const envGain = audioCtx.createGain();

    fundOsc.type = 'sine';
    fundOsc.frequency.setValueAtTime(opts.freq, startTime);

    harm2Osc.type = 'sine';
    harm2Osc.frequency.setValueAtTime(opts.freq * 2, startTime);
    harm2Mix.gain.setValueAtTime(0.22, startTime);

    harm3Osc.type = 'sine';
    harm3Osc.frequency.setValueAtTime(opts.freq * 3, startTime);
    harm3Mix.gain.setValueAtTime(0.06, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, startTime);
    filter.Q.setValueAtTime(0.65, startTime);

    envGain.gain.setValueAtTime(0.0001, startTime);
    envGain.gain.linearRampToValueAtTime(peakGain, attackEnd);
    envGain.gain.setValueAtTime(peakGain, holdEnd);
    envGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    fundOsc.connect(filter);
    harm2Osc.connect(harm2Mix);
    harm2Mix.connect(filter);
    harm3Osc.connect(harm3Mix);
    harm3Mix.connect(filter);
    filter.connect(envGain);
    envGain.connect(outputBus);

    fundOsc.start(startTime);
    harm2Osc.start(startTime);
    harm3Osc.start(startTime);
    fundOsc.stop(startTime + duration + 0.02);
    harm2Osc.stop(startTime + duration + 0.02);
    harm3Osc.stop(startTime + duration + 0.02);
  }

  function setEnabled(bool) {
    enabled = Boolean(bool);
    if (ctx && masterGain) {
      try {
        masterGain.gain.setTargetAtTime(enabled ? 1.0 : 0, ctx.currentTime, 0.015);
      } catch (_err) {
        masterGain.gain.value = enabled ? 1.0 : 0;
      }
    }
    if (enabled && !unlocked) {
      attachUnlockListeners();
    }
  }

  function isEnabled() {
    return enabled;
  }

  function playTap() {
    const audioCtx = prepareForSound();
    if (!audioCtx) return;
    playWoodClick(audioCtx, {
      bandFreq: 1450,
      bandQ: 1.4,
      bodyFreqStart: 380,
      bodyFreqEnd: 260,
      duration: 0.04,
      noiseGain: 0.48,
      bodyGain: 0.36,
    });
  }

  function playDelete() {
    const audioCtx = prepareForSound();
    if (!audioCtx) return;
    playWoodClick(audioCtx, {
      bandFreq: 950,
      bandQ: 1.4,
      bodyFreqStart: 290,
      bodyFreqEnd: 210,
      duration: 0.038,
      noiseGain: 0.4,
      bodyGain: 0.32,
    });
  }

  function playShuffle() {
    const audioCtx = prepareForSound();
    if (!audioCtx) return;
    const bandFreqs = [1100, 1350, 1600];
    const bodyFreqs = [280, 320, 360];
    for (let i = 0; i < bandFreqs.length; i += 1) {
      playWoodClick(audioCtx, {
        bandFreq: bandFreqs[i],
        bandQ: 1.5,
        bodyFreqStart: bodyFreqs[i],
        bodyFreqEnd: bodyFreqs[i] * 0.78,
        duration: 0.032,
        delay: i * 0.032,
        noiseGain: 0.36,
        bodyGain: 0.26,
      });
    }
  }

  function playSuccess(isFullWord) {
    const audioCtx = prepareForSound();
    if (!audioCtx) return;
    if (isFullWord) {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      for (let i = 0; i < notes.length; i += 1) {
        playMarimbaNote(audioCtx, {
          freq: notes[i],
          delay: i * 0.055,
          duration: i === notes.length - 1 ? 0.38 : 0.26,
          gain: 0.4,
          cutoff: 2800,
        });
      }
      return;
    }

    // Normal main-grid word: warm mid-register marimba C5-G5
    playMarimbaNote(audioCtx, {
      freq: 523.25,
      delay: 0,
      duration: 0.24,
      gain: 0.42,
      cutoff: 2800,
    });
    playMarimbaNote(audioCtx, {
      freq: 783.99,
      delay: 0.055,
      duration: 0.3,
      gain: 0.42,
      cutoff: 2800,
    });
  }

  function playBonus() {
    const audioCtx = prepareForSound();
    if (!audioCtx) return;
    // Delicate harp/celesta arpeggio D5 - F#5 - A5 - E6
    const notes = [587.33, 739.99, 880.0, 1318.51];
    for (let i = 0; i < notes.length; i += 1) {
      playMarimbaNote(audioCtx, {
        freq: notes[i],
        delay: i * 0.052,
        duration: i === notes.length - 1 ? 0.42 : 0.28,
        gain: 0.36,
        cutoff: 3000,
      });
    }
  }

  function playError() {
    const audioCtx = prepareForSound();
    if (!audioCtx) return;
    const startTime = audioCtx.currentTime;
    const duration = 0.09;

    const osc = audioCtx.createOscillator();
    const filter = audioCtx.createBiquadFilter();
    const envGain = audioCtx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(260, startTime);
    osc.frequency.exponentialRampToValueAtTime(190, startTime + duration);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(720, startTime);
    filter.Q.setValueAtTime(0.7, startTime);

    envGain.gain.setValueAtTime(0.0001, startTime);
    envGain.gain.linearRampToValueAtTime(0.44, startTime + 0.004);
    envGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(envGain);
    envGain.connect(outputBus);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.015);
  }

  function playHint() {
    const audioCtx = prepareForSound();
    if (!audioCtx) return;
    // Two gentle kalimba notes: E5 -> B5
    playMarimbaNote(audioCtx, {
      freq: 659.25,
      delay: 0,
      duration: 0.22,
      gain: 0.38,
      cutoff: 2600,
    });
    playMarimbaNote(audioCtx, {
      freq: 987.77,
      delay: 0.075,
      duration: 0.28,
      gain: 0.38,
      cutoff: 2600,
    });
  }

  function playComplete() {
    const audioCtx = prepareForSound();
    if (!audioCtx) return;
    // Warm marimba progression: C5 - E5 - G5 - B5 - C6
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
    for (let i = 0; i < notes.length; i += 1) {
      playMarimbaNote(audioCtx, {
        freq: notes[i],
        delay: i * 0.075,
        duration: i === notes.length - 1 ? 0.5 : 0.28,
        gain: 0.42,
        cutoff: 3000,
      });
    }
  }

  function playTimeout() {
    const audioCtx = prepareForSound();
    if (!audioCtx) return;
    // Two soft descending notes: G4 -> D4
    playMarimbaNote(audioCtx, {
      freq: 392.0,
      delay: 0,
      duration: 0.28,
      gain: 0.38,
      cutoff: 1800,
    });
    playMarimbaNote(audioCtx, {
      freq: 293.66,
      delay: 0.14,
      duration: 0.36,
      gain: 0.38,
      cutoff: 1800,
    });
  }

  const api = {
    setEnabled: setEnabled,
    isEnabled: isEnabled,
    unlock: unlock,
    playTap: playTap,
    playDelete: playDelete,
    playShuffle: playShuffle,
    playSuccess: playSuccess,
    playBonus: playBonus,
    playError: playError,
    playHint: playHint,
    playComplete: playComplete,
    playTimeout: playTimeout,
  };

  if (global) {
    global.TrocaletraAudio = api;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);

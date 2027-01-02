/* 轻量音效：WebAudio 合成，无外部音频文件 */
window.Sfx = (function () {
  let ctx = null;
  let enabled = true;

  function ac() {
    if (ctx) {
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
      return ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (e) { return null; }
    return ctx;
  }

  function tone(freq, start, dur, type, vol, endFreq) {
    if (!enabled) return;
    const c = ac();
    if (!c) return;
    const t0 = c.currentTime + start;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.05, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  return {
    play(name) {
      if (!enabled) return;
      try {
        if (name === 'happy') {
          tone(523.25, 0, 0.16, 'sine', 0.05);
          tone(659.25, 0.07, 0.18, 'sine', 0.05);
          tone(783.99, 0.14, 0.24, 'sine', 0.045);
        } else if (name === 'shy') {
          tone(659.25, 0, 0.2, 'sine', 0.045);
          tone(880, 0.1, 0.28, 'sine', 0.04);
        } else if (name === 'angry') {
          tone(196, 0, 0.2, 'sawtooth', 0.04, 110);
          tone(392, 0.02, 0.1, 'square', 0.022, 180);
        } else if (name === 'pout') {
          tone(330, 0, 0.18, 'triangle', 0.04, 247);
        } else if (name === 'switch') {
          tone(740, 0, 0.06, 'sine', 0.018);
        } else if (name === 'tap') {
          tone(520, 0, 0.05, 'triangle', 0.03, 680);
        } else if (name === 'coin') {
          tone(987.77, 0, 0.08, 'square', 0.014);
          tone(1318.51, 0.06, 0.16, 'square', 0.012);
        } else if (name === 'clue') {
          tone(440, 0, 0.22, 'sine', 0.035);
          tone(554.37, 0.12, 0.26, 'sine', 0.03);
          tone(659.25, 0.24, 0.38, 'sine', 0.028);
        } else if (name === 'open') {
          tone(392, 0, 0.14, 'sine', 0.03, 587.33);
        } else if (name === 'thud') {
          tone(130, 0, 0.14, 'triangle', 0.05, 70);
        } else if (name === 'error') {
          tone(220, 0, 0.12, 'square', 0.022, 170);
          tone(196, 0.1, 0.16, 'square', 0.02, 150);
        } else if (name === 'tick') {
          tone(920, 0, 0.035, 'square', 0.012, 760);
        } else if (name === 'pour') {
          tone(300, 0, 0.07, 'triangle', 0.026, 240);
          tone(240, 0.06, 0.08, 'triangle', 0.02, 200);
        } else if (name === 'boom') {
          tone(160, 0, 0.35, 'sawtooth', 0.055, 45);
          tone(90, 0.04, 0.5, 'triangle', 0.055, 40);
          tone(420, 0.02, 0.12, 'square', 0.02, 140);
        }
      } catch (e) { /* 音频不可用时静默 */ }
    },
    setEnabled(v) {
      enabled = !!v;
      if (!enabled) {
        if (ctx && ctx.state === 'running') { try { ctx.suspend(); } catch (e) {} }
      } else {
        ac();
      }
    },
    isEnabled() { return enabled; }
  };
})();

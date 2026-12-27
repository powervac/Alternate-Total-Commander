// the loudspeaker: pieces of 128 samples from the page; when too many wait (the window was in the background), the oldest are left out
registerProcessor('speaker', class extends AudioWorkletProcessor {
  constructor() { super(); this.list = []; this.port.onmessage = (e) => { this.list.push(e.data); if (this.list.length > 48) this.list.splice(0, this.list.length - 24); }; }
  process(_in, out) { const s = this.list.shift(); if (s) for (let i = 0; i < out[0][0].length; i++) out[0][0][i] = (s[i] || 0) * 0.35; return true; }
});

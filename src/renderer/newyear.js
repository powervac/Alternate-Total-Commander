'use strict';
// New Year: from December 20 to January 10 a garland hangs under the toolbar, and a firework is seen when the program starts, at midnight of the
// New Year and after a click on the garland. It never takes the keyboard or the mouse from the panels. Configuration > Display turns it off.
// Uses helpers from app.js (store, api). COMMANDER_TODAY=<date> is the clock of the tests.

const NY_COLORS = ['#ff3b30', '#ffb300', '#22b14c', '#2f7dff', '#e040fb'];
const nyShift = api.today ? new Date(api.today) - Date.now() : 0;
const nyNow = () => new Date(Date.now() + nyShift);
const nySeason = (d) => (d.getMonth() === 11 && d.getDate() >= 20) || (d.getMonth() === 0 && d.getDate() <= 10);
const nyCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches; // the user wants no moving things: the lamps do not blink, no firework

/** the garland is there when it is its time and the user wants it */
function applyNewYear() {
  const on = nySeason(nyNow()) && store.get('newYear', true) !== false;
  let g = document.getElementById('garland');
  if (!on) {
    if (g) g.remove();
    nyStop();
    return false;
  }
  if (g) return true;
  g = document.createElement('div');
  g.id = 'garland';
  g.setAttribute('aria-hidden', 'true');
  const step = 34, w = step * NY_COLORS.length;
  const layer = (cls, inner) => {
    const d = document.createElement('i');
    d.className = cls;
    d.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="22">${inner}</svg>`)}")`;
    g.appendChild(d);
  };
  const lamp = (i, more) => `<path d="M${i * step + 17} 8c3 2 4.2 4.6 4.2 7a4.2 4.8 0 0 1-8.4 0c0-2.4 1.2-5 4.2-7z" ${more}/>`;
  // the wire with the lamps that are off; the light of every colour is a layer of its own that comes and goes
  layer('ny-wire', NY_COLORS.map((c, i) => `<path d="M${i * step} 1q17 10 34 0" fill="none" stroke="#2e7d4f" stroke-width="1.6"/>` + lamp(i, `fill="${c}" fill-opacity=".45" stroke="#0004" stroke-width=".6"`) + `<rect x="${i * step + 15}" y="5" width="4" height="4" rx="1" fill="#2e7d4f"/>`).join(''));
  NY_COLORS.forEach((c, i) => layer('ny-light ny-' + i, `<circle cx="${i * step + 17}" cy="14" r="8" fill="${c}" fill-opacity=".28"/>` + lamp(i, `fill="${c}"`) + `<circle cx="${i * step + 15.5}" cy="13" r="1.3" fill="#fff" fill-opacity=".85"/>`));
  g.onmousedown = (e) => { e.preventDefault(); nyFirework(5000); }; // the keyboard stays in the panel
  document.getElementById('panels').before(g);
  return true;
}

let nyShow = null; // the firework that is seen now: { canvas, end }

function nyStop() {
  if (nyShow) nyShow.canvas.remove();
  nyShow = null;
}

/** rockets rise and burst over the window for ms; the mouse goes through them */
function nyFirework(ms) {
  if (nyCalm()) return;
  const end = performance.now() + ms;
  if (nyShow) { nyShow.end = Math.max(nyShow.end, end); return; }
  const canvas = document.createElement('canvas');
  canvas.id = 'firework';
  document.body.appendChild(canvas);
  const show = (nyShow = { canvas, end });
  const g = canvas.getContext('2d');
  const rnd = (a, b) => a + Math.random() * (b - a);
  let rockets = [], sparks = [], next = 0, last = performance.now();
  const burst = (r) => {
    const n = 60, v = rnd(120, 230), two = NY_COLORS[Math.floor(rnd(0, NY_COLORS.length))];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, s = v * (i % 3 ? 1 : 0.55) * rnd(0.85, 1.1);
      sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: rnd(0.9, 1.6), c: i % 3 ? r.c : two });
    }
  };
  const frame = (now) => {
    if (nyShow !== show) return;
    const t = Math.min(0.05, (now - last) / 1000), W = innerWidth, H = innerHeight, k = devicePixelRatio;
    last = now;
    if (canvas.width !== Math.round(W * k) || canvas.height !== Math.round(H * k)) { canvas.width = Math.round(W * k); canvas.height = Math.round(H * k); }
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, W, H);
    g.lineCap = 'round';
    if (now < show.end && now >= next) {
      const h = rnd(H * 0.45, H * 0.8); // how high it goes; the speed is what gravity (420) takes away on the way
      rockets.push({ x: rnd(W * 0.1, W * 0.9), y: H, vy: -Math.sqrt(2 * 420 * h), c: NY_COLORS[Math.floor(rnd(0, NY_COLORS.length))] });
      next = now + rnd(250, 700);
    }
    const line = (p, vx, vy, len, width) => { g.strokeStyle = p.c; g.lineWidth = width; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - vx * len, p.y - vy * len); g.stroke(); };
    rockets = rockets.filter((r) => {
      r.vy += 420 * t;
      r.y += r.vy * t;
      if (r.vy > -40) { burst(r); return false; }
      line(r, 0, r.vy, 0.04, 2.5);
      return true;
    });
    sparks = sparks.filter((s) => {
      s.age += t;
      s.vx *= 1 - 1.3 * t;
      s.vy = s.vy * (1 - 1.3 * t) + 90 * t;
      s.x += s.vx * t;
      s.y += s.vy * t;
      g.globalAlpha = Math.max(0, 1 - s.age / s.life);
      line(s, s.vx, s.vy, 0.06, 2.2);
      return s.age < s.life;
    });
    g.globalAlpha = 1;
    if (now >= show.end && !rockets.length && !sparks.length) { nyStop(); return; }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** at every midnight: the season begins or ends, the New Year is greeted (not when the computer slept through it) */
function nyMidnight() {
  const now = nyNow(), next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  setTimeout(() => {
    const d = nyNow();
    if (applyNewYear() && d.getMonth() === 0 && d.getDate() === 1 && d - next < 300000) nyFirework(20000);
    nyMidnight();
  }, Math.max(0, next - now) + 20);
}

if (applyNewYear()) setTimeout(() => { if (document.getElementById('garland')) nyFirework(6000); }, 800);
nyMidnight();

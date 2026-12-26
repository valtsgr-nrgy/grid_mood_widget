__parts(); // Grid Mood: is now a good time to use power, and if not, when? For Victoria (VIC1), on wholesale prices and the renewable share.
// Data: my own feed of AEMO pre-dispatch and rooftop solar forecasts, plus Open-Meteo for heat and cloud.
const FEED = "https://valtsgr-nrgy.github.io/nem_widget_feed/vic1.json";
const WX = "https://api.open-meteo.com/v1/forecast?latitude=-37.81&longitude=144.96&hourly=temperature_2m,cloud_cover&timeformat=unixtime&forecast_days=3";
const HOME_TZ = "Australia/Melbourne", HOUR = 3600000, NEM = 10 * HOUR;   // NEM time is UTC+10 all year
const HOT = 30;       // °C in the next 12 hours: I will run the air con
const SPIKE = 50;     // c/kWh: a price spike
const LATE = 90 * 60000;   // a forecast older than this says so
// A typical day's use by hour (0 = midnight, NEM time), as a share of the busiest hour. GENERIC: put in your own with
// tools/usage_profile.py. Its evening peak sets when the widget expects you to cook dinner.
const USAGE = [0.3, 0.22, 0.18, 0.16, 0.16, 0.2, 0.35, 0.55, 0.6, 0.45, 0.38, 0.35, 0.34, 0.33, 0.34, 0.4, 0.55, 0.75, 0.95, 1.0, 0.85, 0.7, 0.55, 0.4];

const P = (light, dark) => ({ light, dark });
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const INK = P("#1C2430", "#EEF1F5"), GRAY = P("#1C2430C4", "#EEF1F5C4"), FAINT = P("#1C243026", "#EEF1F52E");
const LIGHT = { good: P("#2E7D4F", "#6FD49A"), mid: P("#A15C00", "#F2C24F"), bad: P("#C2412F", "#F07A6E") };
const ALARM = P("#A93020", "#F58C81");
const TINTS = [P("#E1EDE6", "#13201F"), P("#EAEFE3", "#181F1C"), P("#F2EEE4", "#1E1D1C"), P("#F4E9E4", "#221A1C"), P("#F5E2E2", "#26181C")];   // sage to rose, by the hour's grade
const BASE = P("#F7F8F7", "#0B111A");
const HOUR_FMT = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: HOME_TZ });
const localHour = ms => +HOUR_FMT.format(new Date(ms)) % 24;

// GRADES. Price is graded against the next 12 hours: the cheapest third of that range is good, the dearest third is poor.
// Fixed rules on top: below 0c always good, a spike always poor, nothing over 20c good, nothing at 5c or less poor,
// and if the 12 hours span under 4c every hour is fair. Mix: good above 60% renewable, fair 40-60%, poor below 40%.
const LVL = { good: 0, mid: 1, bad: 2 };
const mixLvl = x => (x.ren == null ? "mid" : x.ren > 0.6 ? "good" : x.ren >= 0.4 ? "mid" : "bad");
function hours(slots, now, step, count) {
  const start = Math.floor(now / step) * step, h0 = Math.floor(now / HOUR) * HOUR, out = [];
  const ps = slots.filter(s => s.t > h0 && s.t <= h0 + 12 * HOUR).map(s => s.p / 10).filter(p => p >= 0 && p < SPIKE);
  const lo = Math.min(...ps), span = Math.max(...ps) - lo, flat = !ps.length || span < 4;
  const priceLvl = p => (p < 0 ? "good" : p >= SPIKE ? "bad" : flat ? "mid" : p <= lo + span / 3 && p <= 20 ? "good" : p > lo + 2 * span / 3 && p > 5 ? "bad" : "mid");
  for (let i = 0; i < count; i++) {
    const at = start + i * step, part = slots.filter(s => s.t > at && s.t <= at + step);
    if (!part.length) break;   // the forecast ends here: no gaps, so the index is always the hour
    const avg = k => { const v = part.map(s => s[k]).filter(x => typeof x === "number"); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const x = { at, price: avg("p") / 10, ren: avg("r"), wind: avg("w"), farm: avg("s"), roof: avg("f") };
    x.lvl = priceLvl(x.price); x.mix = mixLvl(x); x.spike = x.price >= SPIKE; x.neg = x.price < 0;
    x.sum = x.spike ? 4 : x.neg ? 0 : LVL[x.lvl] + LVL[x.mix];   // price and mix count the same
    x.good = x.sum <= 1;
    out.push(x);
  }
  return out;
}
const cents = v => (v == null ? "–" : Math.abs(v) >= 99.5 ? (v < 0 ? "−" : "") + "$" + (Math.abs(v) / 100).toFixed(2) : (v < 0 ? "−" : "") + (Math.abs(v) < 9.95 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))) + "c");
const pct = x => (x && x.ren != null ? Math.round(x.ren * 100) + "%" : "–");

// THE ANSWER, worked out once and used by every size and the Lock Screen, so that no two can disagree.
function answer(ctx) {
  const slots = ctx.state.slots ?? [], now = ctx.now, hs = hours(slots, now, HOUR, 24), half = hours(slots, now, HOUR / 2, 48), h0 = hs[0];
  const h12 = ctx.units?.hours !== 24;
  const hr = ms => new Intl.DateTimeFormat(h12 ? "en-AU" : "en-GB", h12 ? { hour: "numeric", hour12: true, timeZone: HOME_TZ } : { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: HOME_TZ }).format(new Date(ms)).replace(/\s/g, "").toLowerCase();
  const heat = (ctx.state.heat ?? []).filter(x => x.t > now - HOUR && x.t <= now + 12 * HOUR), hot = heat.some(x => x.c >= HOT), cloud = heat.length ? heat[0].k / 100 : 0.3;
  if (!h0) return { hs, hr, hot, cloud, oh: [], jobs: [], verdict: "Waiting", tail: "for prices", short: "Wait" };
  // The verdict, and when it changes. A spike or a price below zero has its own word, and ends when that ends.
  const kind = x => (h0.spike ? x.spike : h0.neg ? x.neg : x.good === h0.good && !x.spike), end = hs.find((x, i) => i && !kind(x)), endAt = end ? end.at : null;
  const verdict = h0.spike ? "Price spike" : h0.neg ? "Paid to use" : h0.good ? "Good now" : "Hold off", short = h0.spike ? "Spike" : h0.neg ? "Paid" : h0.good ? "Good" : "Wait";
  const ahead = h0.spike ? null : hs.slice(1, 7).find(x => x.spike);   // a spike in the next 6 hours
  const tail = ahead ? "spike at " + hr(ahead.at) : endAt ? "till " + hr(endAt) : h0.good ? "all day" : "for now";
  // THE JOBS. Each needs its whole run to be good. If a run that starts now is good, the answer is now.
  // Else it is the best start on the hour in the next 12 hours: the best grade first, then the lowest price.
  const run = (n, ok) => { let best = null;
    for (let i = 0; i + n <= half.length && i < 24; i++) { const s = half[i], seg = half.slice(i, i + n);
      if ((i && s.at % HOUR) || !ok(localHour(s.at))) continue;
      const g = seg.some(x => x.spike) ? 9 : seg.reduce((a, x) => a + x.sum, 0) / n, price = seg.reduce((a, x) => a + x.price, 0) / n, w = { at: s.at, now: !i, x: Math.max(0, (s.at - h0.at) / HOUR), len: n / 2, g, price, good: g <= 1 };
      if (!i && w.good) return w;
      if (!best || g < best.g - 0.01 || (g < best.g + 0.01 && price < best.price)) best = w; }
    return best; };
  // Dinner starts in the 2 hours before my evening peak in USAGE; breakfast from 6 to 9. The next one counts.
  const peakUse = USAGE.reduce((b, v, i) => (i >= 16 && i <= 22 && v > USAGE[b] ? i : b), 16), shift = localHour(now) - new Date(now + NEM).getUTCHours(), din = (peakUse + shift + 24) % 24;
  const isDinner = k => k >= din - 2 && k < din, isBreakfast = k => k >= 6 && k < 9;
  const next = half.slice(0, 24).find(x => isDinner(localHour(x.at)) || isBreakfast(localHour(x.at))), meal = next && isBreakfast(localHour(next.at)) ? "Breakfast" : "Dinner";
  const jobs = [
    { icon: "washing-machine", name: "Washer", w: run(4, () => true) },
    { icon: "plate", name: "Dishes", w: run(4, k => k < 17 || k >= 21) },
    { icon: "cooking-pot", name: meal, w: next ? run(2, meal === "Dinner" ? isDinner : isBreakfast) : null, none: "later" },
    { icon: "snowflake", name: hot ? "Pre-cool" : "Air con", w: hot ? run(4, k => k >= 8 && k < 18) : null, none: hot ? "coast" : "mild" }];
  for (const j of jobs) { j.on = !!j.w && j.w.good && j.w.now; j.when = j.w ? (j.w.now ? "now" : hr(j.w.at)) : j.none; }
  const gen = ctx.state.gen ?? 0, asOf = gen && now - gen > LATE ? "As of " + hr(gen) : null;
  const oh = hs.slice(0, 12), peak = oh.reduce((a, b) => (b.price > a.price ? b : a));
  return { hs, oh, h0, hr, hot, cloud, verdict, short, tail, endAt, ahead, jobs, asOf, peak };
}

// WHERE THE SUN IS. Sunrise and sunset in Melbourne, by the sunrise equation (within a few minutes).
function sunTimes(ms) {
  const R = Math.PI / 180, J = Math.round(Math.floor((ms + NEM) / 864e5) + 2440587.5 - 2451545.0 + 0.5008) - 144.96 / 360, M = (357.5291 + 0.98560028 * J) % 360;
  const L = (M + 1.9148 * Math.sin(M * R) + 0.02 * Math.sin(2 * M * R) + 282.9372) % 360, T = 2451545.0 + J + 0.0053 * Math.sin(M * R) - 0.0069 * Math.sin(2 * L * R);
  const dec = Math.asin(Math.sin(L * R) * Math.sin(23.4397 * R)), lat = -37.81 * R, w = Math.acos((Math.sin(-0.833 * R) - Math.sin(lat) * Math.sin(dec)) / (Math.cos(lat) * Math.cos(dec))) / R;
  return { rise: (T - w / 360 - 2440587.5) * 864e5, set: (T + w / 360 - 2440587.5) * 864e5 };
}
function phaseOf(now) {   // day, dusk (40 minutes around sunrise and sunset) or night; t runs 0 to 1 across the day or the night
  const a = sunTimes(now), T = 40 * 60000;
  if (now >= a.rise && now <= a.set) return { kind: now - a.rise < T || a.set - now < T ? "dusk" : "day", t: (now - a.rise) / (a.set - a.rise), up: true };
  const set = now > a.set ? a.set : sunTimes(now - 864e5).set, rise = now > a.set ? sunTimes(now + 864e5).rise : a.rise;
  return { kind: now - set < T || rise - now < T ? "dusk" : "night", t: (now - set) / (rise - set), up: false };
}

// THE LANDSCAPE, painted. It is the grid mix: turbines for wind, rows of panels for solar farms, panels on roofs for rooftop
// solar, and a power station whose units and steam grow with coal, gas and the rest. W x H is the band over the card, HT the widget.
function land(c, W, H, HT, m, kind, cloud, glass) {   // glass: only what shows through the blurred card
  const TAU = Math.PI * 2, night = kind === "night", dusk = kind === "dusk", glow = [], V = (H - 10) / H;   // V: where the card begins, as a share of H
  const poly = (pts, fill) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fillStyle = fill; c.fill(); };
  const grad = (x0, y0, x1, y1, ...stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
  const ridge = (f, fill) => { c.beginPath(); c.moveTo(-14, HT); for (let x = -14; x <= W + 14; x += 3) c.lineTo(x, f(x)); c.lineTo(W + 14, HT); c.closePath(); c.fillStyle = fill; c.fill(); };
  const n = (x, s, k) => c.noise(x / H * s + k, k * 1.7);
  c.seed(7);
  // Clouds, as many as the real cloud cover, lit from above.
  const nc = Math.round(1 + cloud * 5);
  if (!glass) c.layer({ filter: "blur(" + (H * 0.012).toFixed(1) + "px)", globalAlpha: night ? 0.16 : 0.92 }, () => {
    for (let i = 0; i < nc; i++) { const cx = W * ((0.16 + i * 0.618) % 1), cy = H * (0.13 + 0.17 * ((i * 0.37) % 1)), s = H * (0.1 + 0.07 * c.random());
      for (let j = 0; j < 9; j++) { const u = (j - 4) / 4, r = s * (0.95 - 0.62 * u * u) * (0.75 + 0.35 * c.random()), x = cx + u * s * 2.5, y = cy - r * 0.45;
        c.fillStyle = grad(0, y - r, 0, y + r, dusk ? "#FCE3D2" : "#FFFFFF", dusk ? "#D9A9A4" : cloud > 0.7 ? "#C3CBD3" : "#DDE6EC"); c.beginPath(); c.ellipse(x, y, r * 1.25, r * 0.8, 0, 0, TAU); c.fill(); } } });
  // Two far ranges and a haze between them and the hills.
  const f1 = x => H * (0.5 - 0.075 * n(x, 1.1, 3) - 0.03 * n(x, 3.3, 9)), f2 = x => H * (0.565 - 0.05 * n(x, 1.5, 14) - 0.02 * n(x, 5, 4));
  ridge(f1, grad(0, H * 0.38, 0, H * 0.66, "#93AABD", "#C3D1DB")); ridge(f2, grad(0, H * 0.46, 0, H * 0.7, "#7F9CA6", "#B5C8C8"));
  // The hills where the turbines stand.
  const f3 = x => H * (0.64 - 0.05 * Math.sin(x / W * 4.4 + 0.5) - 0.018 * n(x, 2.2, 21));
  ridge(f3, grad(0, H * 0.56, 0, H * 0.95, "#A9C3A2", "#8FB089", "#7FA37C"));
  c.save(); c.beginPath(); c.moveTo(-14, HT); for (let x = -14; x <= W + 14; x += 4) c.lineTo(x, f3(x)); c.lineTo(W + 14, HT); c.closePath(); c.clip();
  for (let i = 0; i < 9; i++) { const x = W * (i / 8) - H * 0.2, w = H * (0.5 + 0.5 * c.random()), y = H * (0.66 + 0.05 * c.random());   // paddocks
    poly([[x, y], [x + w, y - H * 0.02], [x + w * 1.35, y + H * 0.1], [x - w * 0.1, y + H * 0.12]], ["#C9CE9A55", "#8DB48455", "#B8C78E55", "#7BA47A44"][i % 4]); }
  c.restore();
  const bush = (x, y, r, a = "#5E8265", b = "#86A982") => { if (glass) return; c.fillStyle = "#2B453122"; c.beginPath(); c.ellipse(x + r * 0.3, y, r * 1.5, r * 0.25, 0, 0, TAU); c.fill();
    c.fillStyle = a; c.beginPath(); c.arc(x, y - r * 0.8, r, 0, TAU); c.arc(x + r * 0.9, y - r * 0.55, r * 0.7, 0, TAU); c.arc(x - r * 0.85, y - r * 0.5, r * 0.65, 0, TAU); c.fill();
    c.fillStyle = b; c.beginPath(); c.arc(x - r * 0.25, y - r * 1.05, r * 0.62, 0, TAU); c.arc(x - r, y - r * 0.65, r * 0.36, 0, TAU); c.fill(); };
  for (let i = 0; i < Math.round(W / H * 7); i++) { const x = c.random() * W, r = H * (0.009 + 0.008 * c.random()); bush(x, f3(x) + H * (0.03 + 0.06 * c.random()), r, "#6C9171", "#8DB08A"); }
  // Wind: one turbine for about 7% of the mix, along the ridge, nearer ones larger.
  const nT = m && !glass && m.wind > 0.02 ? Math.max(1, Math.min(9, Math.round(m.wind * 14))) : 0, spots = [0.52, 0.72, 0.38, 0.62, 0.8, 0.45, 0.3, 0.67, 0.57];
  spots.slice(0, nT).map((x, i) => ({ x: x * W, h: H * [0.42, 0.38, 0.34, 0.27, 0.3, 0.24, 0.27, 0.22, 0.2][i], a: i * 0.83 + 0.35 })).sort((a, b) => a.h - b.h).forEach(({ x, h, a }) => {
    const y = f3(x) + h * 0.06, top = y - h, w = h * 0.026;
    poly([[x - w, y], [x - w * 0.45, top], [x + w * 0.45, top], [x + w, y]], grad(x - w, 0, x + w, 0, "#FFFFFF", "#C2CDD4"));
    for (let k = 0; k < 3; k++) { c.save(); c.translate(x, top); c.rotate(a + k * TAU / 3); c.beginPath(); c.moveTo(0, -w * 0.3); c.quadraticCurveTo(h * 0.1, -w * 1.5, h * 0.52, 0); c.quadraticCurveTo(h * 0.2, w * 0.6, 0, w * 0.4); c.closePath(); c.fillStyle = k === 1 ? "#DCE4E8" : "#FAFCFC"; c.fill(); c.restore(); }
    c.fillStyle = "#EEF3F5"; c.beginPath(); c.arc(x, top, w * 1.1, 0, TAU); c.fill(); glow.push([x, top - w, h * 0.035, "#FF5A4A"]); });
  // The plain in front of the hills.
  const f4 = x => H * (V - 0.15 + 0.022 * Math.sin(x / W * 5 + 2) + 0.008 * n(x, 3, 33));
  ridge(f4, grad(0, H * (V - 0.17), 0, HT, "#9DBB8C", "#6E9A70", "#4F7C5B", "#44705A"));
  // Transmission towers and their lines run across it: the grid itself.
  const pyl = (glass ? [] : [[-0.03, 0.4], [0.4, 0.3], [0.625, 0.22], [0.81, 0.17], [1.02, 0.135]]).map(([x, h]) => ({ x: x * W, y: f4(x * W) + H * 0.015, h: h * H }));
  c.strokeStyle = "#5B6B73"; c.lineCap = "round";
  for (const { x, y, h } of pyl) { const w = h * 0.13, t = h * 0.035; c.lineWidth = Math.max(0.45, h * 0.017); c.beginPath();
    c.moveTo(x - w, y); c.lineTo(x - t, y - h * 0.62); c.lineTo(x, y - h); c.lineTo(x + t, y - h * 0.62); c.lineTo(x + w, y);
    for (let k = 0; k < 4; k++) { const a = k / 4, b = (k + 1) / 4, wa = w + (t - w) * a, wb = w + (t - w) * b; c.moveTo(x - wa, y - h * 0.62 * a); c.lineTo(x + wb, y - h * 0.62 * b); c.moveTo(x + wa, y - h * 0.62 * a); c.lineTo(x - wb, y - h * 0.62 * b); }
    for (const [v, u] of [[0.66, 0.2], [0.82, 0.15]]) { c.moveTo(x - h * u, y - h * v); c.lineTo(x + h * u, y - h * v); }
    c.stroke(); }
  c.lineWidth = Math.max(0.35, H * 0.004); c.strokeStyle = "#5B6B73B0"; c.beginPath();
  for (let i = 0; i + 1 < pyl.length; i++) for (const [v, u] of [[0.66, 0.2], [0.66, -0.2], [0.82, 0.15], [0.82, -0.15]]) { const a = pyl[i], b = pyl[i + 1], x0 = a.x + a.h * u, y0 = a.y - a.h * v, x1 = b.x + b.h * u, y1 = b.y - b.h * v;
    c.moveTo(x0, y0); c.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + H * 0.07, x1, y1); }
  c.stroke();
  // Coal, gas and the rest: 1 to 3 cooling towers and a stack, with steam that grows with the share.
  if (m) { const s = H * 0.36, y = H * (V + 0.02), x0 = W * 0.03 + H * 0.1, nU = Math.max(1, Math.min(3, Math.ceil(m.other * 3.2))), tw = s * 0.62, k = Math.min(1, m.other * 1.25);
    c.fillStyle = "#1F382A33"; c.beginPath(); c.ellipse(x0 + tw * nU * 0.55 + s * 0.5, y, tw * nU * 0.62 + s * 0.75, s * 0.07, 0, 0, TAU); c.fill();
    const hall = x0 + tw * 0.86 * nU, stx = hall + s * 0.5, tall = s * 1.32;   // the stack stands behind the hall
    if (!glass) c.layer({ filter: "blur(" + (H * 0.014).toFixed(1) + "px)", globalAlpha: night ? 0.45 : 0.9 }, () => {
      for (let u = 0; u < nU; u++) for (let j = 0; j < 9; j++) { const q = j / 8, r = tw * (0.2 + 0.36 * q) * (0.5 + 0.6 * k) * (0.8 + 0.4 * c.random()), px = x0 + tw * (0.5 + 0.86 * u) + q * q * s * 0.75 * (0.5 + k) + (c.random() - 0.5) * tw * 0.2, py = y - s * (0.98 + q * 0.75 * (0.35 + 0.65 * k));
        c.fillStyle = grad(px - r, py - r, px + r, py + r, dusk ? "#FFE9DC" : "#FFFFFF", dusk ? "#C9A3A3" : "#CBD4DA"); c.globalAlpha = 0.85 - 0.5 * q; c.beginPath(); c.arc(px, py, r, 0, TAU); c.fill(); }
      c.globalAlpha = 0.5 * k; c.fillStyle = "#8D949A"; for (let j = 0; j < 7; j++) { c.beginPath(); c.arc(stx + s * (0.03 + 0.09 * j), y - tall - s * 0.035 * j, s * (0.03 + 0.012 * j), 0, TAU); c.fill(); } });
    poly([[stx - s * 0.045, y], [stx - s * 0.028, y - tall], [stx + s * 0.028, y - tall], [stx + s * 0.045, y]], grad(stx - s * 0.045, 0, stx + s * 0.045, 0, "#EDE8E1", "#A8A29B"));
    for (const v of [0.86, 0.74]) poly([[stx - s * 0.032, y - tall * v], [stx - s * 0.03, y - tall * (v + 0.06)], [stx + s * 0.03, y - tall * (v + 0.06)], [stx + s * 0.032, y - tall * v]], "#CF6F5C");
    glow.push([stx, y - tall, s * 0.035, "#FF5A4A"]);
    for (let u = nU - 1; u >= 0; u--) { const x = x0 + tw * 0.86 * u, h = s * 0.96, a = tw * 0.5, cx = x + a, wall = p => a * (0.62 + 0.38 * Math.pow(Math.abs(p - 0.74) / 0.74, 1.7));
      c.beginPath(); for (let i = 0; i <= 12; i++) { const p = i / 12; c.lineTo(cx - wall(p), y - h * p); } for (let i = 12; i >= 0; i--) { const p = i / 12; c.lineTo(cx + wall(p), y - h * p); } c.closePath();
      c.fillStyle = grad(cx - a, 0, cx + a, 0, "#CFC9C1", "#F1EDE7", "#C9C2BA", "#8F8982"); c.fill();
      c.strokeStyle = "#7D776F2E"; c.lineWidth = Math.max(0.3, s * 0.008); c.beginPath(); for (let i = -3; i <= 3; i++) for (let j = 0; j <= 6; j++) { const p = j / 6, X = cx + wall(p) * Math.sin(i * 0.42), Y = y - h * p; j ? c.lineTo(X, Y) : c.moveTo(X, Y); } c.stroke();
      const rt = wall(1); c.fillStyle = "#6E6861"; c.beginPath(); c.ellipse(cx, y - h, rt, rt * 0.17, 0, 0, TAU); c.fill(); c.fillStyle = "#B9B2AA"; c.beginPath(); c.ellipse(cx, y - h + rt * 0.05, rt * 0.86, rt * 0.1, 0, 0, TAU); c.fill();
      c.fillStyle = "#5F5A5440"; c.fillRect(cx - a * 0.98, y - h * 0.045, a * 1.96, h * 0.045); }
    const hw = s * 0.86, hh = s * 0.36, d = s * 0.13;   // the turbine hall in 3D
    poly([[hall, y], [hall, y - hh], [hall + hw, y - hh], [hall + hw, y]], grad(0, y - hh, 0, y, "#DDD6CD", "#B9B1A7")); poly([[hall + hw, y], [hall + hw, y - hh], [hall + hw + d, y - hh - d * 0.5], [hall + hw + d, y - d * 0.35]], "#938C83"); poly([[hall, y - hh], [hall + d, y - hh - d * 0.5], [hall + hw + d, y - hh - d * 0.5], [hall + hw, y - hh]], "#F0EBE4");
    c.fillStyle = "#7E8C96"; for (let i = 0; i < 6; i++) c.fillRect(hall + hw * (0.07 + i * 0.15), y - hh * 0.74, hw * 0.1, hh * 0.24);
    if (night || dusk) for (let i = 0; i < 6; i++) glow.push([hall + hw * (0.12 + i * 0.15), y - hh * 0.62, s * 0.04, "#FFD98A"]); }
  // Solar farms: rows of tilted panels in perspective, one row for about 5% of the mix.
  const nS = m ? Math.min(6, Math.round(m.farm * 20)) : 0, fx = W * 0.545, fw = Math.min(W * 0.23, H * 1.1);
  for (let i = 0; i < nS; i++) { const q = (i + 6 - nS) / 5, y = H * (V - 0.135 + 0.125 * q), w = fw * (0.78 + 0.32 * q), h = H * (0.02 + 0.02 * q), x = fx - w * 0.5 + H * 0.05 * q, sk = h * 0.7;
    c.fillStyle = "#1F382A3A"; c.beginPath(); c.moveTo(x, y + h * 0.35); c.lineTo(x + w, y + h * 0.35); c.lineTo(x + w - sk, y + h * 0.85); c.lineTo(x - sk, y + h * 0.85); c.closePath(); c.fill();
    poly([[x, y + h * 0.3], [x + sk, y - h], [x + w + sk, y - h], [x + w, y + h * 0.3]], grad(x, 0, x + w, 0, "#39618C", "#5D8CB8", "#A9CBE4", "#4C7BA8", "#335880"));
    c.strokeStyle = "#D7E6F080"; c.lineWidth = Math.max(0.3, h * 0.06); c.beginPath(); for (let k = 0; k <= 9; k++) { const X = x + w * k / 9; c.moveTo(X, y + h * 0.3); c.lineTo(X + sk, y - h); } c.moveTo(x + sk / 2, y - h * 0.35); c.lineTo(x + w + sk / 2, y - h * 0.35); c.stroke();
    c.strokeStyle = "#F2F8FB"; c.lineWidth = Math.max(0.4, h * 0.09); c.beginPath(); c.moveTo(x + sk, y - h); c.lineTo(x + w + sk, y - h); c.stroke(); }
  // The town. The roofs carry panels by the share of rooftop solar: all of them at about half of the mix.
  const lots = [[0.745, V - 0.055, 0.8], [0.835, V - 0.075, 0.72], [0.93, V - 0.05, 0.8], [0.785, V + 0.035, 1.05], [0.89, V + 0.045, 1.1]], nR = m ? Math.min(5, Math.round(m.roof * 10)) : 0, order = [3, 4, 0, 2, 1];
  bush(W * 0.705, H * V, H * 0.03); bush(W * 0.985, H * V, H * 0.034);
  lots.forEach(([X, Y, k], i) => { const s = Math.min(H * 0.17, W * 0.052) * k, x = X * W - s / 2, y = Y * H, hw = s * 0.95, wh = s * 0.4, rh = s * 0.38, d = s * 0.42, on = order.indexOf(i) < nR;
    c.fillStyle = "#1F382A33"; c.beginPath(); c.ellipse(x + s * 0.75, y + s * 0.02, s * 0.95, s * 0.1, 0, 0, TAU); c.fill();
    poly([[x, y], [x, y - wh], [x + hw, y - wh], [x + hw, y]], ["#F6EFE4", "#EDE7DF", "#F3E6D8", "#F8F3EB", "#EFE6DA"][i]); poly([[x + hw, y], [x + hw, y - wh], [x + hw + d / 2, y - wh - rh], [x + hw + d, y - wh], [x + hw + d, y - d * 0.12]], "#CDBFB0");
    const R = [[x - s * 0.06, y - wh + s * 0.03], [x + s * 0.17, y - wh - rh], [x + hw + d / 2, y - wh - rh], [x + hw + s * 0.02, y - wh + s * 0.03]]; poly(R, ["#B5654C", "#8D6A5E", "#A85F4B", "#9C5B49", "#B8705A"][i]);
    if (on) { const at = (u, v) => { const a = R[0], b = R[1], e = R[2], g = R[3], l = [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v], r = [g[0] + (e[0] - g[0]) * v, g[1] + (e[1] - g[1]) * v]; return [l[0] + (r[0] - l[0]) * u, l[1] + (r[1] - l[1]) * u]; };
      poly([at(0.1, 0.14), at(0.1, 0.88), at(0.9, 0.88), at(0.9, 0.14)], grad(x, 0, x + hw + d / 2, 0, "#2F5580", "#4F80AE", "#B4D3E8", "#3C6793")); c.strokeStyle = "#E3EEF5A0"; c.lineWidth = Math.max(0.3, s * 0.018); c.beginPath(); for (const u of [0.3, 0.5, 0.7]) { c.moveTo(...at(u, 0.14)); c.lineTo(...at(u, 0.88)); } c.moveTo(...at(0.1, 0.51)); c.lineTo(...at(0.9, 0.51)); c.stroke(); }
    c.fillStyle = "#7F97A6"; c.fillRect(x + hw * 0.14, y - wh * 0.74, hw * 0.2, wh * 0.4); c.fillRect(x + hw * 0.66, y - wh * 0.74, hw * 0.2, wh * 0.4); c.fillStyle = "#7A5B4B"; c.fillRect(x + hw * 0.43, y - wh * 0.7, hw * 0.14, wh * 0.7);
    if (night || dusk) for (const u of [0.24, 0.76]) glow.push([x + hw * u, y - wh * 0.54, s * 0.1, "#FFD27A", 1]); });
  // The foreground: mown lines, grass and two gum trees at the edges.
  c.strokeStyle = "#3F6B4E2E"; c.lineWidth = H * 0.02; c.beginPath(); for (let i = -7; i <= 7; i++) { c.moveTo(W * 0.5 + i * H * 0.2, H * 1.02); c.lineTo(W * 0.5 + i * H * 0.75, HT); } c.stroke();
  // The hour colours the land, then the lights come on.
  if (night || dusk) { c.globalCompositeOperation = "source-atop"; c.fillStyle = night ? grad(0, H * 0.3, 0, HT, "#2A3F6CB8", "#16284AB8", "#0A1628D8") : grad(0, H * 0.3, 0, HT, "#E88E6A4D", "#7A4F6A52", "#3A2C5270"); c.fillRect(-14, 0, W + 28, HT); c.globalCompositeOperation = "source-over";
    for (const [x, y, r, col, home] of glow) { const g = c.createRadialGradient(x, y, 0, x, y, r * 4); g.addColorStop(0, col + "99"); g.addColorStop(1, col + "00"); c.fillStyle = g; c.fillRect(x - r * 4, y - r * 4, r * 8, r * 8); c.fillStyle = col; if (home) c.fillRect(x - r * 0.9, y - r * 0.7, r * 1.8, r * 1.4); else { c.beginPath(); c.arc(x, y, r * 0.7, 0, TAU); c.fill(); } } }
}
// The scene: sky and sun (native, so that they can move for free), the painted land, and the land again, blurred, under the glass card.
const SKIES = { day: ["#8DB9DA", "#DCEAF0"], dusk: ["#8E86B4", "#F6C9A8"], night: ["#0F1A3A", "#3A4E7E"] };
const box = (x, y, w, h, ...kids) => ZStack({ align: "topLeading", width: w, height: h, frameAlign: "topLeading", offset: { x, y } }, kids);
function backdrop(ctx, a, W, HT, H) {
  const ph = phaseOf(ctx.now), x = a.h0, r2 = v => Math.round(v * 20) / 20;
  const m = !x || x.ren == null ? null : { wind: r2(x.wind ?? x.ren / 2), farm: r2(x.farm ?? 0), roof: r2(x.roof ?? 0), other: r2(1 - x.ren) }, cloud = Math.round(a.cloud * 4) / 4;
  const d = Math.round(H * 0.24), t = Math.max(0, Math.min(1, ph.t)), x0 = a.asOf ? 106 : W * 0.1, sx = x0 + t * (W * 0.84 - d - x0), sy = H * (0.07 + (1 - Math.sin(Math.PI * t)) * 0.33), g = d * 3.2;
  const say = m ? "The grid now: " + Math.round(m.wind * 100) + "% wind, " + Math.round((m.farm + m.roof) * 100) + "% solar, the rest mostly coal and gas" : "A quiet landscape, waiting for the grid mix";
  const cardY = H - 10, cardH = HT - H + 4;
  return [
    Rectangle({ fill: { linear: SKIES[ph.kind], from: "top", to: "bottom" }, width: W, height: H }),
    ph.kind === "night" ? Path({ d: [[0.07, 0.3], [0.16, 0.1], [0.27, 0.24], [0.36, 0.07], [0.45, 0.31], [0.56, 0.13], [0.64, 0.27], [0.74, 0.09], [0.83, 0.33], [0.9, 0.4]].flatMap(([u, v]) => [["M", u, v], ["L", u + 0.0005, v]]), width: W, height: H, stroke: "#F3E6B8C0", lineWidth: 1.6, lineCap: "round" }) : null,
    box(sx + d / 2 - g / 2, sy + d / 2 - g / 2, g, g, Circle({ fill: { radial: ph.up ? (ph.kind === "dusk" ? ["#FFB27A99", "#FFB27A00"] : ["#FFF1BE99", "#FFF1BE00"]) : ["#F3E6B833", "#F3E6B800"], radius: g / 2 }, width: g, height: g })),
    box(sx, sy, d, d, ph.up ? Circle({ fill: ph.kind === "dusk" ? "#F7A56B" : "#FFDE7A", width: d, height: d })
      : Path({ d: [["M", 0.62, 0.08], ["C", 0.3, 0.12, 0.14, 0.4, 0.2, 0.62], ["C", 0.28, 0.9, 0.66, 1, 0.92, 0.76], ["C", 0.6, 0.78, 0.38, 0.46, 0.62, 0.08], ["Z"]], fill: "#F3E6B8", width: d, height: d })),
    Canvas({ key: JSON.stringify([ctx.family, W, HT, m, ph.kind, cloud]), label: say, width: W, height: HT }, c => {
      land(c, W, H, HT, m, ph.kind, cloud);
      c.save(); c.beginPath(); c.roundRect(6, cardY, W - 12, cardH, 20); c.clip(); c.layer({ filter: "blur(7px)" }, () => land(c, W, H, HT, m, ph.kind, cloud, true)); c.restore(); }),
    Rectangle({ fill: ph.kind === "night" ? "clear" : P("#0B142600", "#0B142680"), width: W, height: HT }),   // dark mode: a dimmed day
    box(6, cardY, W - 12, cardH, RoundedRectangle({ radius: 20, fill: { linear: [{ color: x ? TINTS[x.sum] : TINTS[2], opacity: 0.84 }, { color: BASE, opacity: 0.9 }], from: "top", to: "bottom" }, width: W - 12, height: cardH }))];
}
// The dishwasher has no stock icon, so it is drawn: a plate with a sparkle, the same size as the other icons.
function glyph(name, o) {
  if (name !== "plate") return Icon(name, o);
  const z = o.font, k = z * 0.32, p = z * 0.74, lw = Math.max(1.3, z * 0.065), solid = o.style === "fill", ring = (d, c) => Circle({ stroke: c, lineWidth: lw, width: d, height: d });
  return ZStack({ width: o.width, height: o.height, frameAlign: o.frameAlign, opacity: o.opacity, label: o.label, accentable: o.accentable }, ZStack({ width: z, height: z },
    ZStack({ width: p, height: p, offset: { x: -z * 0.07, y: z * 0.07 } }, solid ? Circle({ fill: o.color, width: p, height: p }) : ring(p - lw, o.color), ring(p * 0.52, solid ? BASE : o.color)),
    Path({ d: [["M", 0.5, 0], ["Q", 0.5, 0.5, 1, 0.5], ["Q", 0.5, 0.5, 0.5, 1], ["Q", 0.5, 0.5, 0, 0.5], ["Q", 0.5, 0.5, 0.5, 0], ["Z"]], fill: o.color, width: k, height: k, offset: { x: z * 0.34, y: -z * 0.34 } })));
}

widget = {
  layout: 2,
  initialState: { slots: null, at: 0, gen: 0, heat: null },
  refreshMinutes: 30,
  async load(ctx) {
    const [r, w] = await Promise.all([fetch(FEED), fetch(WX).catch(() => null)]);
    if (!r.ok) throw new Error("HTTP " + r.status + " for the NEM feed");
    const d = await r.json();
    if (!Array.isArray(d?.rows)) throw new Error("the NEM feed has no rows");
    const r3 = v => Math.round(v * 1000) / 1000, slots = [];
    for (const x of d.rows) {   // t: end of the half hour. p: $/MWh. res: renewable share, rooftop solar included
      const t = Date.parse(x.t);
      if (isNaN(t) || typeof x.p !== "number" || t < ctx.now - HOUR || t > ctx.now + 30 * HOUR) continue;
      const s = { t, p: x.p, r: typeof x.res === "number" ? x.res : null }, sum = (x.wind || 0) + (x.solar || 0) + (x.roof || 0);
      if (s.r != null && sum > 0) { s.w = r3(s.r * (x.wind || 0) / sum); s.s = r3(s.r * (x.solar || 0) / sum); s.f = r3(s.r * (x.roof || 0) / sum); }
      slots.push(s);
    }
    slots.sort((a, b) => a.t - b.t);
    ctx.state.slots = slots; ctx.state.at = ctx.now; ctx.state.gen = Date.parse(d.generated) || ctx.now;
    try {   // the weather is a nice-to-have: prices still show without it
      const h = w && w.ok ? (await w.json())?.hourly : null;
      if (Array.isArray(h?.time)) ctx.state.heat = h.time.map((t, i) => ({ t: t * 1000, c: h.temperature_2m?.[i], k: h.cloud_cover?.[i] ?? 30 })).filter(x => x.t > ctx.now - 2 * HOUR && x.t < ctx.now + 26 * HOUR && typeof x.c === "number");
    } catch (e) { /* keep the last weather */ }
  },
  actions: { async refresh(ctx) { await widget.load(ctx); } },
  leftOut: { small: ["refresh"] },
  timeline(ctx) { const next = Math.ceil((ctx.now + 1000) / 1800000) * 1800000; return Array.from({ length: 8 }, (_, i) => ({ at: next + i * 1800000, state: {} })); },   // the grade and the sun move every half hour
  relevantNow(ctx) { const a = answer(ctx); return !!a.h0 && (a.h0.spike || a.h0.neg || !!a.ahead); },
  render(ctx) {
    const f = ctx.family, W = ctx.width, HT = ctx.height, a = answer(ctx), { h0, oh, hr, jobs } = a, big = ctx.largeText;
    const H = { small: 64, medium: 56, large: 96, extraLarge: 128, extraWide: 128 }[f] ?? 96;
    const t = (s, font, weight, o = {}) => Text(String(s), { font: big && font < 22 ? 22 : font, weight, color: INK, lineLimit: 1, ...(big ? { minScale: 0.55 } : {}), ...o });
    const night = phaseOf(ctx.now).kind === "night", skyInk = night ? "#F2F5FA" : INK;
    const root = content => ZStack({ align: "topLeading", fullBleed: true, containerBackground: P("#4F7C5B", "#1C2E25"), color: INK, tint: P("#2E7D4F", "#6FD49A"), ...FULL }, backdrop(ctx, a, W, HT, H), content,
      a.asOf ? box(18, 15, 110, 18, t(a.asOf, 13, "medium", { color: skyInk, width: 110, frameAlign: "leading" })) : null,
      f === "small" ? null : box(W - 55, 11, 44, 44, Button({ action: "refresh", label: "Refresh" }, ZStack({ align: "topTrailing", width: 44, height: 44 }, Rectangle({ fill: "clear", width: 44, height: 44 }), Icon("arrow-clockwise", { font: 17, weight: "bold", color: skyInk, padding: { top: 3, trailing: 5 } })))));
    const card = (o, ...kids) => root(VStack({ align: "leading", spacing: 0, padding: { top: H + 4, leading: 20, trailing: 20, bottom: 16 }, ...o, ...FULL, frameAlign: "topLeading" }, kids));
    // Pieces that the sizes share. The strip and the bars are 1 Path for each grade, so they cost almost nothing.
    const blocks = (w, h, pick, color, o = {}) => { const ix = oh.map((x, i) => (pick(x) ? i : -1)).filter(i => i >= 0);
      return ix.length ? Path({ d: ix.flatMap(i => [["M", (i + 0.09) / 12, 0.5], ["L", (i + 0.91) / 12, 0.5]]), width: w, height: h, stroke: color, lineWidth: h, lineCap: "butt", ...o }) : null; };
    const strip = (w, h) => ZStack({ width: w, height: h, label: "Good hours in the next 12: " + (oh.filter(x => x.good).map(x => hr(x.at)).join(", ") || "none") },
      blocks(w, h, x => !x.good, FAINT), blocks(w, h, x => x.good, INK, { accentable: true }));
    const fact = (icon, value, what, font) => HStack({ spacing: 3, label: what + " " + value }, Icon(icon, { font: font - 2, weight: "bold", color: GRAY }), t(value, font, font > 15 ? "light" : "medium", { monospacedDigit: true, fixedSize: !big, color: font > 15 ? INK : GRAY, contentTransition: "numericText" }));
    const jobIcon = (j, font, size) => glyph(j.icon, { font, style: j.on ? "fill" : "regular", color: j.on ? INK : GRAY, opacity: j.on ? 1 : 0.55, accentable: j.on, width: size, height: size, label: j.name + ": " + (j.on ? "good to run now" : "best " + j.when) });
    const wait = card({}, t("Waiting for prices", 15, "semibold"));

    if (f === "small") return !h0 ? card({}, t("Waiting", 20, "semibold", { height: 24 }), t("for prices", 15, "regular", { color: GRAY, height: 20 })) : card({ top: 0 },
      t(a.verdict, 20, "semibold", { height: 24, contentTransition: "numericText" }),
      a.endAt ? HStack({ spacing: 0, height: 20 }, t("for ", 15, "regular", { color: GRAY }), Text({ date: a.endAt, style: "relative" }, { font: big ? 22 : 15, color: GRAY, lineLimit: 1, minScale: 0.7 })) : t(h0.good ? "all day" : "no good hour yet", 15, "regular", { color: GRAY, height: 20 }),
      Spacer({ minLength: 2, maxHeight: 4 }),
      a.ahead ? HStack({ spacing: 3, height: 17 }, Icon("lightning", { font: 13, style: "fill", color: ALARM, label: "Spike" }), t(cents(a.ahead.price) + " at " + hr(a.ahead.at), 13, "semibold", { color: ALARM }))
        : HStack({ spacing: 10, height: 17 }, fact("currency-dollar", cents(h0.price), "Price now", 13), fact("leaf", pct(h0), "Renewable now", 13)),
      Spacer({ minLength: 3 }), strip(W - 40, 10));

    if (!h0) return wait;

    // The price bars. A bar stops at 3 times the dearest normal hour, so that a spike does not flatten the rest; its label has the real price.
    const n = oh.length, axis = w => [0, 3, 6, 9].filter(k => k < n).map(k => t(k ? hr(oh[k].at) : "Now", 13, "regular", { color: GRAY, width: w / 4, frameAlign: "leading" }));
    const priceBars = (cw, h, pad, groups, fat = 0.56) => { const normal = Math.max(8, ...oh.filter(x => !x.spike).map(x => x.price)), top = Math.min(a.peak.price, Math.max(SPIKE, normal * 3)), hi = Math.max(4, top), lo = Math.min(0, ...oh.map(x => Math.max(x.price, -hi / 2)));
      const bw = cw / 12 * fat, y = v => (pad + (hi - Math.max(lo, Math.min(hi, v))) / (hi - lo) * (h - pad - 2)) / h, r = bw / 2 / h, z = y(0);
      const bars = ([pick, color, main]) => { const ds = oh.flatMap((x, i) => { if (!pick(x)) return []; const e = y(x.price), up = x.price >= 0, q = up ? Math.min(z - r, e + r) : Math.max(z + r, e - r); return [["M", (i + 0.5) / 12, up ? z - r : z + r], ["L", (i + 0.5) / 12, q + (up ? -0.0005 : 0.0005)]]; });
        return ds.length ? Path({ d: ds, width: cw, height: h, stroke: color, lineWidth: bw, lineCap: "round", accentable: main }) : null; };
      const pi = oh.indexOf(a.peak), lw = 56, lx = Math.max(0, Math.min(cw - lw, (pi + 0.5) * cw / 12 - lw / 2)), rules = Path({ d: [3, 6, 9].filter(k => k < n).flatMap(k => [["M", k / 12, 0], ["L", k / 12, 1]]), width: cw, height: h - pad, stroke: GRAY, lineWidth: 1, dash: [2, 3], opacity: 0.45 });
      return ZStack({ align: "topLeading", width: cw, height: h, label: "Price in the next 12 hours: " + cents(h0.price) + " now, peak " + cents(a.peak.price) + " at " + hr(a.peak.at) + ". Good hours: " + (oh.filter(x => x.good).map(x => hr(x.at)).join(", ") || "none") },
        box(0, pad, cw, h - pad, rules), groups.map(bars), fat < 0.5 && !pi ? null : box(lx, y(a.peak.price) * h - 17, lw, 16, t(cents(a.peak.price), 13, "semibold", { width: lw, textAlign: "center" }))); };

    // Medium: the answer and the 2 numbers on top. Under them the jobs as icon and time, and 12 hours of price: good hours solid, the rest pale.
    if (f === "medium") { const cell = j => HStack({ spacing: 5, height: 26, width: 60 }, jobIcon(j, 20, 22), t(j.w ? j.when : "–", 13, "semibold", { color: j.w && j.w.good ? INK : GRAY, width: 33, frameAlign: "leading", minScale: 0.8 }));
      const cw = W - 40 - 122 - 14;
      return card({ bottom: 12 }, HStack({ spacing: 10, height: 24, maxWidth: "infinity" }, t(a.verdict + (a.ahead ? ", " : " ") + a.tail, 15, "semibold", { minScale: 0.8, maxWidth: "infinity", frameAlign: "leading" }), HStack({ spacing: 8 }, fact("currency-dollar", cents(h0.price), "Price now", 13), fact("leaf", pct(h0), "Renewable now", 13))),
        Spacer({ minLength: 2 }), HStack({ align: "center", spacing: 14 }, VStack({ align: "leading", spacing: 6, width: 122 }, HStack({ spacing: 2 }, cell(jobs[0]), cell(jobs[1])), HStack({ spacing: 2 }, cell(jobs[2]), cell(jobs[3]))),
          VStack({ align: "leading", spacing: 0 }, priceBars(cw, 46, 15, [[x => !x.good, { light: "#1C243055", dark: "#EEF1F55C" }], [x => x.good, INK, true]], 0.42), HStack({ spacing: 0, height: 18, padding: { top: 2 } }, axis(cw))))); }

    // The forecast of the larger sizes: price as bars, the mix as a strip, on 1 axis of 12 hours with a line every 3 hours.
    const GUT = 24, byLevel = ["mid", "bad", "good"].map(l => [x => x.lvl === l, LIGHT[l], l === "good"]);
    const forecast = (w, h) => { const cw = w - GUT;
      return VStack({ align: "leading", spacing: 0 },
        HStack({ spacing: 0 }, Icon("currency-dollar", { font: 15, weight: "bold", color: GRAY, width: GUT, frameAlign: "leading", label: "Price" }),
          priceBars(cw, h, 20, byLevel)),
        HStack({ spacing: 0, height: 26 }, Icon("leaf", { font: 15, weight: "bold", color: GRAY, width: GUT, frameAlign: "leading", label: "Renewable share" }),
          ZStack({ width: cw, height: 18, label: "Renewable share in the next 12 hours: " + oh.map(x => hr(x.at) + " " + pct(x)).join(", ") }, ["good", "mid", "bad"].map(l => blocks(cw, 18, x => x.mix === l, LIGHT[l], { opacity: l === "mid" ? 0.8 : 1 })))),
        HStack({ spacing: 0, height: 18 }, Spacer({ minLength: GUT, maxWidth: GUT }), axis(cw))); };
    const facts = HStack({ spacing: 14 }, fact("currency-dollar", cents(h0.price), "Price now", 20), fact("leaf", pct(h0), "Renewable now", 20));

    if (f === "large") return card({}, HStack({ spacing: 0, height: 36, maxWidth: "infinity" }, facts, Spacer({ minLength: 8 }), HStack({ spacing: 9 }, jobs.map(j => jobIcon(j, 22, 26)))),
      Spacer({ minLength: 2 }), forecast(W - 40, HT - H - 4 - 16 - 36 - 44 - 8));

    // Extra large adds a lane for each job: the bar lies under its best hours, solid when they are good, pale when they are only the best there is.
    const lane = (j, w) => { const cw = w - GUT, u = j.w, e = u ? (u.x + u.len) / 12 * cw : 0, st = u ? u.x / 12 * cw : 0;
      const wide = s => s.length * 7 + 8, right = s => e + wide(s) <= cw, fits = s => right(s) || wide(s) <= st, base = j.name + " " + j.when;   // the label never lies on its bar
      const txt = !u ? j.name + (j.when === "mild" ? ", mild day" : ", " + j.when) : !u.good && fits(base + " at best") ? base + " at best" : base, left = u && !right(txt);
      return HStack({ spacing: 0, height: 32, label: j.name + ": " + (u ? (u.good ? "good " : "at best ") + j.when : j.when) }, jobIcon({ ...j, on: false }, 17, GUT - 4), Spacer({ minLength: 4, maxWidth: 4 }),
        ZStack({ align: "leading", width: cw, height: 32 }, u ? Path({ d: [["M", (u.x + 0.25) / 12, 0.5], ["L", Math.min(11.75, u.x + u.len - 0.25) / 12, 0.5]], width: cw, height: 32, stroke: u.good ? INK : FAINT, lineWidth: 14, lineCap: "round", accentable: u.good }) : null,
          t(txt, 13, u && u.good ? "semibold" : "regular", { color: u && u.good ? INK : GRAY, width: cw, frameAlign: !u || left ? "leading" : "trailing" }))); };
    if (f === "extraLarge") return card({}, HStack({ height: 36, maxWidth: "infinity" }, facts, Spacer({ minLength: 0 })), Spacer({ minLength: 2, maxHeight: 6 }), forecast(W - 40, HT - H - 4 - 16 - 36 - 44 - 128 - 16), Spacer({ minLength: 8 }), jobs.map(j => lane(j, W - 40)));

    // iPad: the forecast on the left, the answer and the jobs on the right.
    const col = Math.floor((W - 72) / 2);
    return card({}, HStack({ align: "top", spacing: 32, ...FULL }, VStack({ align: "leading", spacing: 0, width: col }, HStack({ height: 36 }, facts, Spacer({ minLength: 0 })), forecast(col, HT - H - 4 - 16 - 36 - 44 - 4)),
      VStack({ align: "leading", spacing: 0, width: col }, HStack({ height: 36, maxWidth: "infinity" }, t(a.verdict + (a.ahead ? ", " : " ") + a.tail, 20, "semibold", { maxWidth: "infinity", frameAlign: "leading" })), strip(col, 12), Spacer({ minLength: 10, maxHeight: 12 }),
        jobs.map(j => HStack({ spacing: 10, height: 34, maxWidth: "infinity" }, jobIcon(j, 20, 24), t(j.name, 15, "regular", { color: GRAY }), Spacer({ minLength: 4 }), t(j.when, 15, "semibold", { color: j.w && j.w.good ? INK : GRAY }))))));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const a = answer(ctx), icon = !a.h0 ? "hourglass" : a.h0.spike ? "lightning" : a.h0.neg ? "piggy-bank" : a.h0.good ? "leaf" : "hourglass";
      return VStack({ spacing: 0 }, Icon(icon, { font: 20, style: "fill", label: a.verdict }), Text(a.short, { font: 13, weight: "semibold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const a = answer(ctx);
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" }, Text(a.verdict + (a.ahead ? ", " : " ") + a.tail, { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6 }),
        Text(a.h0 ? cents(a.h0.price) + ", " + pct(a.h0) + " renewable" : "Grid Mood", { font: 15, lineLimit: 1, minScale: 0.6 }),
        Text(a.h0 ? "Washer " + a.jobs[0].when + ", dishes " + a.jobs[1].when : " ", { font: 15, color: "secondary", lineLimit: 1, minScale: 0.6 })); },
    inline: ctx => { const a = answer(ctx); return Text(!a.h0 ? "Waiting for prices" : a.verdict + (a.ahead ? ", " : " ") + a.tail); },
  },
};

// PARTS: check.mjs adds all from here to the end. Leave it out when you copy this file.
function __parts() {
const count = (n, one, many = one + "s") => n + " " + (+n === 1 ? one : many);
const share = (part, whole) => (!(whole > 0) || !(part > 0) ? 0 : part >= whole ? 100 : Math.min(Math.max(Math.round(part / whole * 100), 1), 99));
for (const [name, part] of Object.entries({ count, share })) globalThis[name] ??= part;
}
// END OF PARTS

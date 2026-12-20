// Grid Mood: should I use power now? A landscape of the VIC grid mix, a one-line take on cost and mix,
// and a 24 h outlook of prices or mix. Data: my own feed of NEMWEB pre-dispatch + rooftop PV forecasts.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const FEED = "https://valtsgr-nrgy.github.io/nem_widget_feed/vic1.json";
// Today's and tomorrow's top temperature in Melbourne, for the air con advice.
const WX = "https://api.open-meteo.com/v1/forecast?latitude=-37.81&longitude=144.96&daily=temperature_2m_max&timezone=Australia%2FMelbourne&forecast_days=2";
const HOT = 30;   // °C: a day hot enough that I run the AC
// My main loads (what I told Claude): AC on hot days, washing machine mid-day or overnight, induction and oven 7–9pm,
// dishwasher in the evening or first thing in the morning.
const NEM = 10 * 3600000;   // NEM time is AEST, UTC+10, all year
// Typical household use by hour of day (0 = midnight), as a share of the busiest hour. This is a GENERIC curve:
// replace it with your own, made from your meter's half-hourly data with tools/usage_profile.py.
const USAGE = [0.3, 0.22, 0.18, 0.16, 0.16, 0.2, 0.35, 0.55, 0.6, 0.45, 0.38, 0.35, 0.34, 0.33, 0.34, 0.4, 0.55, 0.75, 0.95, 1.0, 0.85, 0.7, 0.55, 0.4];
// Grid prices only: my free 11am–2pm window is deliberately left out of the widget (too much noise).
const HOME_TZ = "Australia/Melbourne";
// Absolute flags on top of the day's ranking: a spike is 50c/kWh ($500/MWh) or more; below 0 the grid pays to use power.
const SPIKE = 50;
const HOUR_FMT = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: HOME_TZ });
const localHour = ms => +HOUR_FMT.format(new Date(ms)) % 24;
const P = (light, dark) => ({ light, dark });
// Calm style (cues from the Oura app): flat silhouettes with no outlines, a gradient sky, muted colour, light-weight numbers.
// The ground under the landscape carries a soft tint from sage (cheap and clean) to rose (pricey and fossil), by the hour's score.
const SKIES = [P("#E4EEE8", "#13201F"), P("#ECEFE4", "#181F1C"), P("#F2EEE4", "#1E1D1C"), P("#F4E9E4", "#221A1C"), P("#F5E4E4", "#26181C")];
const BASE = P("#F7F8F7", "#0B111A");   // the ground fades to this at the bottom
const skyOf = h => (h ? SKIES[Math.max(0, Math.min(4, Math.round(h.score * 4)))] : P("#EAEFF2", "#121A22"));
const BANDS = { go: { word: "Go for it", short: "Go", icon: "leaf" },
  okay: { word: "It's okay", short: "Okay", icon: "scales" }, avoid: { word: "Hold off", short: "Wait", icon: "factory" } };
const FLAGS = { spike: { word: "Price spike", short: "Spike", icon: "lightning" }, neg: { word: "Paid to use", short: "Paid", icon: "piggy-bank" } };
const INK = P("#1C2430", "#EEF1F5"), GRAY = P("#1C2430B0", "#EEF1F5B0"), MUTED = P("#1C243094", "#EEF1F594"), SUN = P("#E9B44C", "#F2C66A");
const SOFT = P("#FFFFFF8C", "#FFFFFF40");   // thin inner lines (panel grid), no outlines anywhere
const C = { sun: "#F4CD6E", glow: "#F4CD6E40", sunLow: "#EE9F6A", glowLow: "#EE9F6A40",
  hill: P("#A9C2B3", "#2C4239"), hillBack: P("#CBDBD1", "#1E302B"), hillNight: P("#3C5249", "#1B2A26"), hillBackNight: P("#2C3D3A", "#14201E"),
  tower: P("#FBFCFC", "#D7DEE3"), blade: P("#FBFCFC", "#D7DEE3"), hub: P("#C7D2D9", "#9AA8B2"),
  panel: P("#6D8FAD", "#6A8CAA"), frame: P("#AFC0CE", "#4F6578"), leg: P("#9AA6AF", "#5C6A75"),
  factory: P("#B9B3AD", "#6B6661"), roof: "#AEB6BC", stack: P("#ADA7A1", "#5F5A56"), stripe: P("#D9937F", "#B9786A"), window: P("#8F8983", "#4A4642"),
  smoke: P("#E4E5E7B3", "#9EA3A880"), cloud: P("#FFFFFFD9", "#FFFFFF8C"), haze: P("#D4D6D9D9", "#8E949A4D"), moon: "#F3E6B8", star: "#F3E6B8B3", bolt: "#F2C24F" };
const nemHour = ms => new Date(ms + NEM).getUTCHours();

// Hourly slots of the next 24 h: price (c/kWh), carbon (kg/kWh est.), renewable share, score 0 (best) to 1 (worst), band.
// Price is graded against the next 12 hours: the cheapest third of that range is good, the dearest third poor.
// Absolute rules on top: below 0c always good, 50c+ (a spike) always poor, never good above 20c, never poor at 5c or less,
// and if the 12 hours span under 4c, every hour is fair. Mix stays fixed: good above 60% renewable, fair 40-60%, poor below 40%.
const LVL = { good: 0, mid: 1, bad: 2 };
let PCUT = null;   // set by hours() from the 12 hours that follow its start
const priceLvl = x => (x.price < 0 ? "good" : x.price >= SPIKE ? "bad" : !PCUT ? (x.price <= 20 ? "mid" : "bad")
  : x.price <= PCUT.lo && x.price <= 20 ? "good" : x.price > PCUT.hi && x.price > 5 ? "bad" : "mid");
const mixLvl = x => (x.ren == null ? "mid" : x.ren > 0.6 ? "good" : x.ren >= 0.4 ? "mid" : "bad");
const LIGHT = { good: P("#2E7D4F", "#6FD49A"), mid: P("#A15C00", "#F2C24F"), bad: P("#C2412F", "#F07A6E") };
// The dishwasher has no stock icon, so it is drawn: a plate (rim and well) with a small sparkle for "clean".
// It takes two of an Icon's styles: fill (solid plate, well ring in the card colour) and regular (outline). Anything else is a Phosphor Icon.
function glyph(name, o = {}) {
  if (name !== "plate") return Icon(name, o);
  const z = o.font ?? 17, p = z * 0.74, c = o.color ?? INK, st = o.style ?? "regular", lw = Math.max(1.3, z * 0.065), k = z * 0.32, B = Math.round(z * 1.2);
  const plate = st === "fill"
    ? [Circle({ fill: c, width: p, height: p }), Circle({ stroke: BASE, lineWidth: lw, width: p * 0.56, height: p * 0.56 })]
    : [Circle({ stroke: c, lineWidth: lw, width: p - lw, height: p - lw }), Circle({ stroke: c, lineWidth: lw, width: p * 0.5, height: p * 0.5 })];
  const spark = Path({ d: [["M", 0.5, 0], ["Q", 0.5, 0.5, 1, 0.5], ["Q", 0.5, 0.5, 0.5, 1], ["Q", 0.5, 0.5, 0, 0.5], ["Q", 0.5, 0.5, 0.5, 0], ["Z"]], fill: c, width: k, height: k });
  return ZStack({ width: o.width ?? B, height: o.height ?? B, frameAlign: o.frameAlign, opacity: o.opacity, label: o.label, accentable: o.accentable },
    ZStack({ width: z, height: z },
      ZStack({ width: p, height: p, offset: { x: -z * 0.07, y: z * 0.07 } }, plate),
      ZStack({ width: k, height: k, offset: { x: z * 0.34, y: -z * 0.34 } }, spark)));
}
function hours(state, now, step = 3600000, count = 24) {   // step 30 min gives half-hourly slots, graded the same way
  const all = state.slots || [], start = Math.floor(now / step) * step, out = [];
  const h0 = Math.floor(now / 3600000) * 3600000, ps = all.filter(s => s.t > h0 && s.t <= h0 + 43200000 && typeof s.p === "number").map(s => s.p / 10).filter(p => p >= 0 && p < SPIKE);
  if (ps.length) { const lo = Math.min(...ps), sp = Math.max(...ps) - lo; PCUT = sp < 4 ? { lo: -Infinity, hi: Infinity } : { lo: lo + sp / 3, hi: lo + 2 * sp / 3 }; } else PCUT = null;
  for (let i = 0; i < count; i++) {
    const a = start + i * step, inHour = all.filter(s => s.t > a && s.t <= a + step);
    if (!inHour.length) continue;
    const avg = k => { const v = inHour.map(s => s[k]).filter(x => typeof x === "number"); return v.length ? v.reduce((p, q) => p + q, 0) / v.length : null; };
    out.push({ at: a, price: avg("p") / 10, carbon: avg("c"), ren: avg("r"), sunShare: avg("sf"), use: USAGE[nemHour(a)] });
  }
  // One grading everywhere (icons, tint, sentence, chart, Lock Screen): price and mix each good / fair / poor,
  // the hour's grade is their sum: 0-1 go, 2 okay, 3-4 avoid. A spike is always avoid, a negative price always go.
  for (const h of out) {
    h.spike = h.price >= SPIKE; h.neg = h.price < 0;
    const sum = LVL[priceLvl(h)] + LVL[mixLvl(h)];
    h.score = h.spike ? 1 : h.neg ? 0 : sum / 4; h.band = h.spike ? "avoid" : h.neg ? "go" : sum <= 1 ? "go" : sum === 2 ? "okay" : "avoid";
  }
  return out;
}
function windows(hs) {   // the best and worst paid 2-hour windows ahead
  let best = null, worst = null;
  for (let i = 0; i + 1 < hs.length; i++) { const s = (hs[i].score + hs[i + 1].score) / 2, w = { at: hs[i].at, end: hs[i + 1].at + 3600000, price: (hs[i].price + hs[i + 1].price) / 2, s };
    if (!best || s < best.s) best = w; if (!worst || s > worst.s) worst = w; }
  return { best, worst };
}
// 5 things on the hill stand for the mix, each a fifth: a turbine (wind), a solar panel (rooftop and farms) or a factory (coal, gas and the rest).
function mixOf(h) {
  if (!h || h.ren == null) return null;
  const green = Math.max(0, Math.min(5, Math.round(h.ren * 5))), sun = Math.round(green * (h.sunShare ?? 0.5));
  return [...Array(sun).fill("sun"), ...Array(green - sun).fill("wind"), ...Array(5 - green).fill("fossil")];
}
const cents = v => (v == null || isNaN(v) ? "–" : (Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v)) + "c");
const pctOf = h => (h && h.ren != null ? Math.round(h.ren * 100) : null);

// The landscape is drawn in layers for depth: sky, sun, far ridge, haze, mid hills with trees, haze, near hill.
// Every object is flat-shaded (a lit face and a shaded face) and casts a soft ground shadow. No outlines.
const box = (x, y, w, h, ...kids) => ZStack({ align: "topLeading", width: w, height: h, frameAlign: "topLeading", offset: { x, y } }, kids);
const shape = (d, w, h, fill) => Path({ d, width: w, height: h, fill });   // d in 0..1 of a w x h box
const line = (d, w, h, lw, color = SOFT) => Path({ d, width: w, height: h, stroke: color, lineWidth: lw, lineCap: "round" });
const disc = (cx, cy, r) => [["M", cx + r, cy], ["A", cx, cy, r, 0, 360], ["Z"]];
const V = (a, b) => ({ linear: [a, b], from: "top", to: "bottom" });
const LR = (a, b) => ({ linear: [a, b], from: "leading", to: "trailing" });
const D = {   // depth palette, light and dark
  ridge: P("#AFC0CD", "#56728A"), hazeDay: P("#E6EEF1A6", "#7E9DB4A6"),
  midTop: P("#BFD1C4", "#5E7F6A"), midBot: P("#A9C0B0", "#4E6E5A"), nearTop: P("#9DB9A6", "#4C6E58"), nearBot: P("#86A592", "#3B5A47"),
  tree: P("#86A38F", "#4F7059"), treeShade: P("#6F8E7A", "#3D5A47"), trunk: P("#8B7D70", "#3A332D"),
  shadow: P("#2433301F", "#0000004D"), deep: P("#6E907B", "#2B4535"),
  tower: P("#FAFBFB", "#D3DBE0"), towerShade: P("#D9E0E5", "#9FAAB3"), blade: P("#F4F6F7", "#C9D2D8"),
  panelTop: P("#88A9C6", "#5F84A6"), panelBot: P("#4F6F8E", "#3A5774"), panelEdge: P("#D5E0E8", "#7E95A8"), leg: P("#8C979F", "#55626C"),
  coolLit: P("#D3CEC8", "#77716B"), coolShade: P("#A9A39C", "#55504B"), wallLit: P("#C4BEB7", "#6A655F"), wallShade: P("#9D978F", "#4D4843"),
  roof: P("#D9D4CE", "#7E7872"), stack: P("#B8B2AB", "#605B56"), stripe: P("#D07E6C", "#A9675A"), steam: P("#FFFFFFCC", "#E6EAEE59"), smoke: P("#A8ADB2A6", "#7A808666") };
const groundShadow = (w) => Ellipse({ fill: D.shadow, width: w, height: w * 0.11 });
function turbine(s) {   // s wide, 1.45 s tall; hub at (0.5, 0.2)
  const w = s, h = s * 1.45, hy = h * 0.2, r = s * 0.46;
  return ZStack({ align: "topLeading", width: w, height: h },
    shape([["M", 0.47, 1], ["L", 0.49, 0.2], ["L", 0.5, 0.2], ["L", 0.5, 1], ["Z"]], w, h, D.tower),
    shape([["M", 0.5, 1], ["L", 0.5, 0.2], ["L", 0.51, 0.2], ["L", 0.53, 1], ["Z"]], w, h, D.towerShade),
    box(w / 2 - r, hy - r, r * 2, r * 2, [-80, 40, 160].map(a => shape(blade(0.5, 0.5, 0.5, a), r * 2, r * 2, D.blade))),
    shape([["M", 0.47, 0.185], ["L", 0.58, 0.185], ["Q", 0.6, 0.2, 0.58, 0.215], ["L", 0.47, 0.215], ["Z"]], w, h, D.towerShade),
    shape(disc(0.5, 0.2, 0.03), w, h, D.tower));
}
function blade(hx, hy, len, a) {   // a thin tapering blade from the hub, a degrees clockwise from 3 o'clock
  const r = a * Math.PI / 180, dx = Math.cos(r), dy = Math.sin(r), nx = -dy, ny = dx, p = (u, v) => [hx + dx * len * u + nx * v, hy + dy * len * u + ny * v];
  return [["M", ...p(0, 0.02)], ["Q", ...p(0.3, 0.045), ...p(1, 0.004)], ["L", ...p(1, -0.004)], ["Q", ...p(0.3, -0.01), ...p(0, -0.02)], ["Z"]];
}
function panels(s) {   // a short row of 2 tilted panels in perspective, with legs, a lit top edge and sky reflected in the glass
  const w = s * 1.3, h = s * 0.8, one = (ox, k) => [
    shape([["M", ox + 0.18 * k, 0.62], ["L", ox + 0.2 * k, 1], ["L", ox + 0.23 * k, 1], ["L", ox + 0.22 * k, 0.6], ["Z"]], w, h, D.leg),
    shape([["M", ox + 0.5 * k, 0.5], ["L", ox + 0.52 * k, 0.94], ["L", ox + 0.55 * k, 0.94], ["L", ox + 0.54 * k, 0.48], ["Z"]], w, h, D.leg),
    shape([["M", ox, 0.6], ["L", ox + 0.3 * k, 0.12], ["L", ox + 0.68 * k, 0.1], ["L", ox + 0.62 * k, 0.56], ["Z"]], w, h, V(D.panelTop, D.panelBot)),
    line([["M", ox + 0.3 * k, 0.12], ["L", ox + 0.68 * k, 0.1]], w, h, Math.max(1, s / 40), D.panelEdge),
    line([["M", ox + 0.1 * k, 0.44], ["L", ox + 0.65 * k, 0.4], ["M", ox + 0.2 * k, 0.28], ["L", ox + 0.66 * k, 0.25], ["M", ox + 0.47 * k, 0.11], ["L", ox + 0.31 * k, 0.58]], w, h, Math.max(0.6, s / 70))];
  return ZStack({ align: "topLeading", width: w, height: h }, one(0.3, 0.75), one(0, 0.85));
}
function plant(s, smoky) {   // a coal or gas plant: a cooling tower with steam, a hall in 3D, a tall striped stack with smoke
  const w = s * 1.25, h = s * 1.45;
  const puff = (pts, fill) => pts.map(([x, y, r]) => shape(disc(x, y, r), w, h, fill));
  return ZStack({ align: "topLeading", width: w, height: h },
    smoky ? puff([[0.24, 0.3, 0.1], [0.33, 0.22, 0.12], [0.22, 0.14, 0.1], [0.36, 0.08, 0.08]], D.steam) : null,
    smoky ? puff([[0.83, 0.1, 0.05], [0.9, 0.04, 0.045]], D.smoke) : null,
    shape([["M", 0.04, 1], ["Q", 0.18, 0.66, 0.1, 0.4], ["L", 0.44, 0.4], ["Q", 0.36, 0.66, 0.5, 1], ["Z"]], w, h, LR(D.coolLit, D.coolShade)),
    shape([["M", 0.1, 0.4], ["Q", 0.27, 0.37, 0.44, 0.4], ["Q", 0.27, 0.43, 0.1, 0.4], ["Z"]], w, h, D.coolShade),
    shape([["M", 0.76, 1], ["L", 0.775, 0.16], ["L", 0.825, 0.16], ["L", 0.84, 1], ["Z"]], w, h, LR(D.roof, D.stack)),
    shape([["M", 0.772, 0.24], ["L", 0.828, 0.24], ["L", 0.83, 0.29], ["L", 0.77, 0.29], ["Z"]], w, h, D.stripe),
    shape([["M", 0.5, 1], ["L", 0.5, 0.64], ["L", 0.86, 0.64], ["L", 0.86, 1], ["Z"]], w, h, D.wallLit),
    shape([["M", 0.86, 1], ["L", 0.86, 0.64], ["L", 0.97, 0.6], ["L", 0.97, 0.97], ["Z"]], w, h, D.wallShade),
    shape([["M", 0.5, 0.64], ["L", 0.6, 0.6], ["L", 0.97, 0.6], ["L", 0.86, 0.64], ["Z"]], w, h, D.roof),
    line([["M", 0.56, 0.76], ["L", 0.8, 0.76], ["M", 0.56, 0.86], ["L", 0.8, 0.86]], w, h, Math.max(0.8, s / 50), D.wallShade));
}
function tree(s) {   // a rounded tree, lit on the left
  const w = s * 0.5, h = s * 0.6;
  return ZStack({ align: "topLeading", width: w, height: h },
    shape([["M", 0.46, 1], ["L", 0.48, 0.6], ["L", 0.54, 0.6], ["L", 0.56, 1], ["Z"]], w, h, D.trunk),
    shape(disc(0.55, 0.45, 0.4), w, h, D.treeShade), shape(disc(0.42, 0.4, 0.34), w, h, D.tree), shape(disc(0.6, 0.26, 0.26), w, h, D.tree));
}
function cloud(w, fill) {
  const h = w * 0.5;
  return ZStack({ align: "topLeading", width: w, height: h }, shape([["M", 0.12, 0.95], ["C", -0.04, 0.95, 0, 0.55, 0.2, 0.58], ["C", 0.22, 0.15, 0.6, 0.08, 0.65, 0.45],
    ["C", 0.82, 0.3, 1.02, 0.52, 0.9, 0.7], ["C", 1, 0.8, 0.96, 0.95, 0.84, 0.95], ["Z"]], w, h, V(fill, { color: fill, opacity: 0.55 })));
}
function sunOf(d, night, dusk) {
  if (night) return ZStack({ width: d, height: d }, shape(disc(0.5, 0.5, 0.4), d, d, "#F3E6B81F"),
    shape([["M", 0.6, 0.26], ["C", 0.4, 0.28, 0.3, 0.44, 0.33, 0.58], ["C", 0.37, 0.74, 0.58, 0.78, 0.72, 0.68], ["C", 0.54, 0.68, 0.44, 0.48, 0.6, 0.26], ["Z"]], d, d, C.moon));
  return ZStack({ width: d, height: d }, shape(disc(0.5, 0.5, 0.5), d, d, dusk ? "#EE9F6A2E" : "#F4CD6E2E"), shape(disc(0.5, 0.5, 0.33), d, d, dusk ? C.glowLow : C.glow),
    shape(disc(0.5, 0.5, 0.2), d, d, dusk ? C.sunLow : C.sun));
}
// Sunrise and sunset in Melbourne (Wikipedia's sunrise equation; within a few minutes).
const LAT = -37.81, LON = 144.96, RAD = Math.PI / 180;
function sunTimes(ms) {
  const n = Math.floor((ms + 10 * 3600000) / 864e5) + 2440587.5 - 2451545.0 + 0.5008, J = Math.round(n) - LON / 360;
  const M = (357.5291 + 0.98560028 * J) % 360, C2 = 1.9148 * Math.sin(M * RAD) + 0.02 * Math.sin(2 * M * RAD) + 0.0003 * Math.sin(3 * M * RAD);
  const L = (M + C2 + 180 + 102.9372) % 360, Jt = 2451545.0 + J + 0.0053 * Math.sin(M * RAD) - 0.0069 * Math.sin(2 * L * RAD);
  const dec = Math.asin(Math.sin(L * RAD) * Math.sin(23.4397 * RAD));
  const w = Math.acos((Math.sin(-0.833 * RAD) - Math.sin(LAT * RAD) * Math.sin(dec)) / (Math.cos(LAT * RAD) * Math.cos(dec))) / RAD;
  const toMs = jd => (jd - 2440587.5) * 864e5;
  return { rise: toMs(Jt - w / 360), set: toMs(Jt + w / 360) };
}
// Where the day is: kind day, dusk (40 min either side of sunrise or sunset) or night; t is 0..1 across the day or the night.
function phaseOf(now) {
  const today = sunTimes(now), D = 864e5, T = 40 * 60000;
  if (now >= today.rise && now <= today.set) return { kind: now - today.rise < T || today.set - now < T ? "dusk" : "day", t: (now - today.rise) / (today.set - today.rise), up: true };
  const set = now > today.set ? today.set : sunTimes(now - D).set, rise = now > today.set ? sunTimes(now + D).rise : today.rise;
  return { kind: now - set < T || rise - now < T ? "dusk" : "night", t: (now - set) / (rise - set), up: false };
}
const SKY_BAND = {   // top of the sky to the horizon
  day: { linear: [P("#B9D3E6", "#3F6488"), P("#E9F0F2", "#7E9DB4")], from: "top", to: "bottom" },
  dusk: { linear: [P("#C9B8D6", "#3A3458"), P("#F4D9C6", "#9A6C66")], from: "top", to: "bottom" },
  night: { linear: [P("#1B2442", "#060A16"), P("#34426A", "#16213A")], from: "top", to: "bottom" } };
// The landscape, W x H points. Depth: far ridge in haze, mid hills with trees and 2 of the 5 mix things (smaller, hazier),
// then the near hill with the other 3. Night and dusk lay a tint over all of it.
const HAZE = { day: P("#E6EEF18C", "#7E9DB48C"), dusk: P("#F4D9C68C", "#9A6C668C"), night: P("#34426A73", "#16213A73") };
const TINT = { day: null, dusk: P("#F0A07014", "#2A182033"), night: P("#0E1630A6", "#02040ACC") };
function scene(W, H, mix, phase) {
  const d = Math.round(H * 0.42), isNight = !phase.up, kind = phase.kind, tt = Math.max(0, Math.min(1, phase.t));
  const s = Math.round(Math.min(H * 0.56, (W - 32) / 5.2)), fossil = mix ? mix.filter(k => k === "fossil").length : 0;
  const sx = 16 + tt * (W - 32 - d), sy = H * 0.04 + (1 - Math.sin(Math.PI * tt)) * H * 0.4;
  const stars = kind === "night" ? [[0.18, 0.12], [0.34, 0.26], [0.52, 0.08], [0.7, 0.2], [0.86, 0.1], [0.94, 0.3], [0.08, 0.32]].map(([x, y]) => box(x * W, y * H, 2.5, 2.5, Circle({ fill: C.star }))) : null;
  const label = (isNight ? "Night. " : kind === "dusk" ? "Dusk. " : "Day. ") + (!mix ? "Waiting for the grid mix" : "Grid mix: " + ["sun", "wind", "fossil"].map(k => mix.filter(m => m === k).length + " " + { sun: "solar", wind: "wind", fossil: "coal and gas" }[k]).join(", ") + " of 5");
  const MID = H * 0.71, NEAR = H * 0.93;   // where things stand on the mid hills and on the near hill
  const item = (k, cx, base, sc) => { const q = Math.round(s * sc);
    const [w, h, node] = k === "wind" ? [q, q * 1.45, turbine(q)] : k === "sun" ? [q * 1.3, q * 0.8, panels(q)] : [q * 1.25, q * 1.45, plant(q, true)];
    return [box(cx - w * 0.45, base - w * 0.05, w * 0.9, w * 0.11, groundShadow(w * 0.9)), box(cx - w / 2, base - h, w, h, node)]; };
  const xs = [0.12, 0.31, 0.5, 0.69, 0.88].map(f => 16 + f * (W - 32)), far = [1, 3];
  return ZStack({ align: "topLeading", width: W, height: H, clip: true, label },
    Rectangle({ fill: SKY_BAND[kind], width: W, height: H }),
    stars,
    box(sx, sy, d, d, sunOf(d, isNight, kind === "dusk")),
    box(tt < 0.5 ? W * 0.7 : W * 0.12, H * 0.08, d * 1.3, d * 0.65, cloud(d * 1.3, fossil >= 3 ? C.haze : C.cloud)),
    box(tt < 0.5 ? W * 0.42 : W * 0.5, H * 0.2, d * 0.8, d * 0.4, cloud(d * 0.8, fossil >= 3 ? C.haze : C.cloud)),
    shape([["M", 0, 0.6], ["Q", 0.06, 0.5, 0.13, 0.55], ["Q", 0.2, 0.44, 0.3, 0.52], ["Q", 0.4, 0.58, 0.48, 0.5], ["Q", 0.58, 0.42, 0.68, 0.53], ["Q", 0.78, 0.6, 0.86, 0.5], ["Q", 0.94, 0.44, 1, 0.54], ["L", 1, 1], ["L", 0, 1], ["Z"]], W, H, D.ridge),
    Rectangle({ fill: V({ color: HAZE[kind], opacity: 0 }, HAZE[kind]), width: W, height: H }),
    shape([["M", 0, 0.7], ["Q", 0.22, 0.62, 0.45, 0.69], ["Q", 0.72, 0.76, 1, 0.66], ["L", 1, 1], ["L", 0, 1], ["Z"]], W, H, V(D.midTop, D.midBot)),
    [0.04, 0.6, 0.97].map((f, i) => box(f * W - s * 0.15, MID - s * 0.36 + (i % 2) * 2, s * 0.3, s * 0.36, tree(s * 0.6))),
    (mix || []).map((k, i) => (far.includes(i) ? item(k, xs[i], MID + 2, 0.66) : null)),
    Rectangle({ fill: V({ color: HAZE[kind], opacity: 0 }, { color: HAZE[kind], opacity: 0.45 }), width: W, height: H }),
    shape([["M", -0.02, 0.86], ["Q", 0.3, 0.78, 0.62, 0.84], ["Q", 0.85, 0.88, 1.02, 0.82], ["L", 1.02, 1.05], ["L", -0.02, 1.05], ["Z"]], W, H, V(D.nearTop, D.nearBot)),
    (mix || []).map((k, i) => (far.includes(i) ? null : item(k, xs[i], NEAR, 1))),
    TINT[kind] ? Rectangle({ fill: TINT[kind], width: W, height: H }) : null);
}

widget = {
  layout: 2,
  initialState: { slots: null, at: 0, view: "price" },
  refreshMinutes: 30,
  async load(ctx) {
    const r = await fetch(FEED);
    if (!r.ok) throw new Error("HTTP " + r.status + " for nem feed: " + (await r.text()).slice(0, 200));
    const d = await r.json(), rows = Array.isArray(d?.rows) ? d.rows : null;
    if (!rows) throw new Error("nem feed has no rows");
    const slots = [];
    for (const x of rows) {
      // t: end of the 30-min period; p: $/MWh; ci: est. kg CO2/kWh; res: renewable share incl. rooftop.
      const t = Date.parse(x.t);
      if (isNaN(t) || typeof x.p !== "number" || t < ctx.now - 3600000 || t > ctx.now + 26 * 3600000) continue;
      const sun = (x.solar || 0) + (x.roof || 0), ren = sun + (x.wind || 0);
      slots.push({ t, p: x.p, c: typeof x.ci === "number" ? Math.round(x.ci * 100) / 100 : null,
        r: typeof x.res === "number" ? x.res : null, sf: ren > 0 ? Math.round(sun / ren * 100) / 100 : null });
    }
    slots.sort((a, b) => a.t - b.t);
    ctx.state.slots = slots; ctx.state.at = ctx.now;
    try {   // the weather is a nice-to-have: prices still show without it
      const w = await fetch(WX);
      if (w.ok) { const j = await w.json(), d = j?.daily; if (Array.isArray(d?.time)) ctx.state.wx = d.time.map((day, i) => ({ day, max: d.temperature_2m_max?.[i] ?? null })); }
    } catch (e) { /* keep the last weather */ }
  },
  actions: {
    async refresh(ctx) { await widget.load(ctx); },
    setView(ctx, args) { ctx.state.view = args?.view === "mix" ? "mix" : "price"; },
  },
  leftOut: { small: ["refresh", "setView"], medium: ["setView"], large: ["setView"], extraLarge: ["setView"] },
  timeline(ctx) { const next = Math.ceil((ctx.now + 1000) / 1800000) * 1800000; return Array.from({ length: 8 }, (_, i) => ({ at: next + i * 1800000, state: {} })); },   // the sun moves every half hour
  relevantNow(ctx) {   // a spike or negative price within the hour: bring it to the top of a Smart Stack
    const hs = ctx.state.slots ? hours(ctx.state, ctx.now).slice(0, 2) : [];
    return hs.some(x => x.spike || x.neg);
  },
  render(ctx) {
    const f = ctx.family, W = ctx.width, H = ctx.height, hs = ctx.state.slots ? hours(ctx.state, ctx.now) : [], now = hs[0];
    const sky = skyOf(now), LEFT = { maxWidth: "infinity", frameAlign: "leading" }, view = ctx.state.view === "mix" ? "mix" : "price";
    const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
    const hr = ms => new Intl.DateTimeFormat(ctx.units.hours === 12 ? ctx.locale : "en-GB", { ...(ctx.units.hours === 12 ? { hour: "numeric", hour12: true } : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), timeZone: HOME_TZ }).format(new Date(ms)).replace(" ", "").toLowerCase();
    const { best, worst } = windows(hs), phase = phaseOf(ctx.now);
    // Appliances need time: stove or oven at least 1 hour, washer and dishwasher 2 hours. Grade each over its run from now:
    // a spike anywhere makes it avoid, else the average grade (sum of price and mix levels) decides.
    const halfAll = hours(ctx.state, ctx.now, 1800000, 48);
    const runBand = n => { const w = halfAll.slice(0, n); if (!w.length) return null; if (w.some(x => x.spike)) return "avoid";
      const m = w.reduce((a, x) => a + x.score, 0) / w.length * 4; return m <= 1 ? "go" : m <= 2 ? "okay" : "avoid"; };
    const cookBand = runBand(2), washBand = runBand(4);
    const pct = pctOf(now), mixWords = pct == null ? "an unknown mix" : pct >= 30 ? pct + "% renewable" : "mostly coal and gas";
    // Advice from my own loads: what to run, hold or ease right now.
    const DAY_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: HOME_TZ }), today = DAY_FMT.format(new Date(ctx.now));
    const maxOn = day => (ctx.state.wx || []).find(w => w.day === day)?.max ?? null, tMax = maxOn(today), hot = tMax != null && tMax >= HOT;
    const deg = v => (ctx.units.temperature === "fahrenheit" ? Math.round(v * 9 / 5 + 32) + "°F" : Math.round(v) + "°C");
    const h = localHour(ctx.now), bestAt = best ? hr(best.at) : null, bestSpan = best ? hr(best.at) + "–" + hr(best.end) : null;
    const cheapNight = now && now.band === "go" && (now.ren ?? 0) >= 0.4;
    // Tip from my own loads, on grid prices alone: what to run, hold or ease right now.
    const tip = h >= 17 && h < 21 && cookBand !== "go" ? (hot ? "Induction, not oven; ease the AC." : "Induction, not oven.")
      : washBand === "go" ? (hot ? "Pre-cool, and run the washer." : h >= 21 || h < 6 ? "Fine for an overnight wash." : "Good 2 hours for the washer.")
      : now && now.band === "go" ? (hot ? "Pre-cool now while it's cheap." : "Fine for short jobs.")
      : now && now.band === "avoid" ? (bestAt ? "Big loads at " + bestAt + "." : "Hold big loads.")
      : hot ? "Blinds down to hold the cool."
      : bestAt ? "Big loads best at " + bestAt + "." : "Fine for small jobs.";
    // Now and the next few hours: how it is, until when, and which way it goes next.
    const grade = x => (x.band === "go" ? 0 : x.band === "okay" ? 1 : 2);
    const NOW_WORDS = { go: "Good time", okay: "So-so", avoid: "Hold off" };
    const turn = now ? hs.slice(1, 7).find(x => grade(x) !== grade(now)) : null;
    const lead = !now ? "Waiting for the AEMO forecast."
      : NOW_WORDS[now.band] + (turn ? " till " + hr(turn.at) : " for the next few hours")
        + (!turn ? "." : LVL[priceLvl(turn)] !== LVL[priceLvl(now)] ? (LVL[priceLvl(turn)] < LVL[priceLvl(now)] ? ", then cheaper." : ", then pricier.")
          : (LVL[mixLvl(turn)] < LVL[mixLvl(now)] ? ", then greener." : ", then dirtier."));
    // Spikes and negative prices override the ranking: now, or the first one in the next 6 hours.
    const until = x => { const i = hs.indexOf(x); const e = hs.slice(i).find(y => y.spike !== x.spike || y.neg !== x.neg); return e ? hr(e.at) : null; };
    const flag = now && (now.spike || now.neg) ? now : hs.slice(1, 7).find(x => x.spike || x.neg);
    const flagNow = flag && flag === now;
    const alert = !flag ? null
      : flagNow && flag.spike ? "Price spike: " + cents(flag.price) + (until(flag) ? " till " + until(flag) : "") + ". Switch off what you can."
      : flagNow ? "Paid to use power" + (until(flag) ? " till " + until(flag) : "") + ". Run big loads now."
      : flag.spike ? lead + " Spike " + cents(flag.price) + " at " + hr(flag.at) + ": skip the oven."
      : lead + " Negative price at " + hr(flag.at) + ": run loads then.";
    const story = alert ?? lead + " " + tip;
    const smallAlert = !flag ? null : flagNow ? (flag.spike ? "Spike " + cents(flag.price) + ": switch off." : "Paid to use: run loads.")
      : flag.spike ? "Spike at " + hr(flag.at) + ": hold off." : "Below 0 at " + hr(flag.at) + ": run loads.";
    const nowFacts = now ? cents(now.price) + "/kWh now · " + (pct ?? "–") + "% renewable" : "Waiting for prices";
    // Refresh lives in the widget's top-right corner, over the sky, as a plain ghost icon.
    const again = Button({ action: "refresh" }, ZStack({ width: 32, height: 32 }, Circle({ fill: "clear", width: 32, height: 32 }),
      Icon("arrow-clockwise", { label: "Refresh", font: 17, weight: "bold", color: INK, opacity: 0.7 })));
    const stale = ctx.state.at && ctx.now - ctx.state.at > 3600000 ? Text({ date: ctx.state.at, style: "relative", font: 13, color: MUTED, lineLimit: 1 }) : null;

    // The outlook: 24 bars of price or renewable share, with a toggle.
    const seg = (v, label) => Button({ action: "setView", args: { view: v } }, t(label, 13, "semibold", { color: v === view ? BASE : INK, weight: "medium", height: 32, padding: { horizontal: 14 }, background: v === view ? INK : P("#1F2D3614", "#FFFFFF1F"), cornerRadius: 16 }));
    const oh = hs.slice(0, 12);   // the outlook covers the next 12 hours
    const peak = oh.reduce((a, b) => (!a || b.price > a.price ? b : a), null), green = oh.reduce((a, b) => (!a || (b.ren ?? 0) > (a.ren ?? 0) ? b : a), null);
    // A soft curve: the hourly values are eased twice with their neighbours (1-2-1), then drawn as a Catmull-Rom spline (cubic Béziers).
    const ease = v => v.map((x, i) => ((v[i - 1] ?? x) + 2 * x + (v[i + 1] ?? x)) / 4);
    const smooth = pts => {
      if (pts.length < 3) return pts.map((p, i) => [i ? "L" : "M", ...p]);
      const d = [["M", ...pts[0]]];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
        d.push(["C", p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, ...p2]);
      }
      return d;
    };
    // The outlook: 12 bars of price or renewable share, a toggle,
    // and a faint dashed marker every 3 hours with its clock time underneath.
    const n = oh.length;
    const outlook = (h, w) => !now ? null : VStack({ spacing: 8, maxWidth: "infinity" },
      HStack({ spacing: 8, height: 32 }, seg("price", "Prices"), seg("mix", "Grid mix"), Spacer({ minLength: 0 }),
        t(view === "price" ? "Peak " + cents(peak.price) + " at " + hr(peak.at) : "Greenest " + hr(green.at) + ", " + pctOf(green) + "%", 13, "regular", { color: GRAY, minScale: 0.85 })),
      ZStack({ align: "topLeading", width: w, height: h },
        Chart({ type: "bar", data: oh.map((x, i) => ({ x: String(i), y: view === "price" ? Math.round(x.price * 10) / 10 : (pctOf(x) ?? 0), color: LIGHT[view === "price" ? priceLvl(x) : mixLvl(x)] })),
          xAxis: false, yAxis: false, barRadius: "capsule", barWidth: 0.55, width: w, height: h, label: view === "price" ? "Price, next 12 hours" : "Renewable share, next 12 hours" }),
        Path({ d: [3, 6, 9].filter(k => k < n).flatMap(k => [["M", k / n, 0], ["L", k / n, 1]]), width: w, height: h, stroke: MUTED, lineWidth: 1, dash: [2, 3], opacity: 0.6 })),
      HStack({ spacing: 0, width: w }, [0, 3, 6, 9].filter(k => k < n).map(k => t(k === 0 ? "Now" : hr(oh[k].at), 13, "regular", { color: MUTED, monospacedDigit: true, width: w * Math.min(3, n - k) / n, frameAlign: "leading", padding: { leading: k ? 3 : 0 } })), Spacer({ minLength: 0 })));
    const priceOf = x => cents(x.price);
    // Dishwasher: the cheapest 2-hour run in the next 12 hours that stays clear of 5-9pm.
    const cheapest = hs.slice(0, 12).map((x, i) => [x, hs[i + 1]]).filter(([a, b]) => b && [a, b].every(x => { const k = localHour(x.at); return k < 17 || k >= 21; }))
      .map(([a, b]) => ({ at: a.at, price: (a.price + b.price) / 2 })).reduce((a, b) => (!a || b.price < a.price ? b : a), null);
    const at8 = hs.find(x => localHour(x.at) === 20) ?? hs.find(x => localHour(x.at) === 19);
    const loads = [
      { icon: "washing-machine", title: "Washing machine", line: bestSpan ? "Best " + bestSpan : "Run when it's green", value: best ? cents(best.price) : "–" },
      { icon: "plate", title: "Dishwasher", line: cheapest ? "Delay-start to " + hr(cheapest.at) : "Morning or late night", value: cheapest ? priceOf(cheapest) : "–" },
      { icon: hot ? "thermometer-hot" : "snowflake", title: "Air con" + (tMax != null ? ", " + deg(tMax) + " today" : ""), line: hot ? (worst ? "Pre-cool before " + hr(worst.at) + ", then coast" : "Pre-cool, then coast") : tMax != null ? "Mild day: little needed" : "On hot days, pre-cool early", value: hot && now ? priceOf(now) : "–" },
      { icon: "cooking-pot", title: "Stove and oven, 7–9pm", line: "Peak hours: induction over oven", value: at8 ? priceOf(at8) : "–" },
    ];
    const rows = () => List({ id: "loads", spacing: 0 }, loads.filter(Boolean).map(it => HStack({ spacing: 12, height: 48, maxWidth: "infinity" }, glyph(it.icon, { font: 17, color: INK, label: it.title }),
      VStack({ align: "leading", spacing: 4, ...LEFT }, t(it.title, 13, "semibold"), t(it.line, 13, "regular", { color: GRAY })), t(it.value, 13, "semibold", { monospacedDigit: true, fixedSize: true }))));

    const bandH = { small: 64, medium: 62, large: 86, extraLarge: 102, extraWide: 120 }[f] ?? 120;
    const layer = (...kids) => VStack({ align: "leading", spacing: 10, padding: { top: bandH + 8, leading: 20, trailing: f === "small" ? 20 : 12, bottom: 16 }, ...FULL }, kids);
    const root = content => ZStack({ align: "topLeading", containerBackground: { linear: [sky, BASE], from: "top", to: "bottom" }, fullBleed: true, padding: 0, tint: SUN, color: INK, lineGap: 3, ...FULL },
      // The landscape fills the widget: the scene band on top, the near hill running on to the bottom edge.
      // The data sits on a flat translucent card over it, tinted by the hour's grade (sage to rose): no rim, no shadow.
      scene(W, bandH, mixOf(now), phase),
      box(0, bandH - 1, W, H - bandH + 1, Rectangle({ fill: V(D.nearBot, D.deep), width: W, height: H - bandH + 1 })),
      box(6, bandH - 10, W - 12, H - bandH + 4,
        RoundedRectangle({ radius: 20, fill: V({ color: sky, opacity: 0.8 }, { color: BASE, opacity: 0.88 }), width: W - 12, height: H - bandH + 4 })),
      content,
      f === "small" ? null : box(W - 42, 10, 32, 32, again));

    const small = now ? HStack({ spacing: 4 }, t(cents(now.price), 13, "regular", { color: GRAY }), Icon("leaf", { font: 13, style: "fill", color: GRAY, label: "Renewable" }), t((pct ?? "–") + "%", 13, "regular", { color: GRAY }))
      : t("Waiting for prices", 13, "regular", { color: GRAY });
    // Small: the landscape is "now"; under it, the next 2 hours as 4 half-hours: grade dot, start time, price, renewable share.
    const GRADE = { go: P("#2E7D4F", "#6FD49A"), okay: P("#8A7F70", "#B8AFA3"), avoid: P("#C2412F", "#F07A6E") };
    const hm = ms => new Intl.DateTimeFormat(ctx.units.hours === 12 ? ctx.locale : "en-GB", { hour: "numeric", minute: "2-digit", hour12: ctx.units.hours === 12, timeZone: HOME_TZ }).format(new Date(ms)).replace(/\s?[ap]\.?m\.?/i, "");
    const hr12 = ms => new Intl.DateTimeFormat(ctx.units.hours === 12 ? ctx.locale : "en-GB", { hour: "numeric", minute: "2-digit", hour12: ctx.units.hours === 12, timeZone: HOME_TZ }).format(new Date(ms)).replace(" ", "").toLowerCase();
    // Next 2 hours as 4 half-hours: full start time, a $ for price and a leaf for the mix, coloured green / amber / red,
    // with icon style (solid / two-tone / bold outline) as a second cue. Small shows it alone; medium beside the sentence.
    const halves = halfAll.slice(1, 5);
    const WORD = { good: "good", mid: "fair", bad: "poor" };
    const mark = (icon, lvl, what) => Icon(icon, { font: 17, style: lvl === "bad" ? "bold" : lvl === "mid" ? "duotone" : "fill", color: LIGHT[lvl], ...(lvl === "mid" ? { fill: LIGHT[lvl] } : {}), accentable: true, label: what + " " + WORD[lvl] });
    const table = (opt = {}) => VStack({ align: "leading", spacing: 0, ...opt }, halves.map(x => HStack({ spacing: 10, height: 18 },
      t(hr12(x.at), 13, "regular", { color: GRAY, opacity: 0.85, monospacedDigit: true, width: 58, frameAlign: "leading" }),
      mark("currency-dollar", priceLvl(x), cents(x.price) + ", price"),
      mark("leaf", mixLvl(x), (pctOf(x) ?? "–") + "% renewable, mix"))));
    // Best windows in the next 12 hours (shared by medium and the extra-large lanes): washer and dishwasher 2 h,
    // the next meal 1 h, AC pre-cool 2 h on hot days.
    const GUT = 24, cw = W - 40 - GUT, n12 = oh.length;
    const win = (d, ok) => { let b = null;
      for (let i = 0; i + d <= n12; i++) { const seg = oh.slice(i, i + d); if (!seg.every(x => ok(localHour(x.at)))) continue;
        const sc = seg.some(x => x.spike) ? 9 : seg.reduce((a, x) => a + x.score, 0) / d, p = seg.reduce((a, x) => a + x.price, 0) / d;
        if (!b || sc < b.s || (sc === b.s && p < b.p)) b = { i, d, s: sc, p, at: seg[0].at }; }
      return b; };
    const any = () => true;
    const meals = [{ name: "Dinner", from: 17, to: 21 }, { name: "Breakfast", from: 6, to: 9 }].map(m => ({ ...m, w: win(1, k => k >= m.from && k < m.to) })).filter(m => m.w)
      .sort((a, b) => oh.findIndex(x => { const k = localHour(x.at); return k >= a.from && k < a.to; }) - oh.findIndex(x => { const k = localHour(x.at); return k >= b.from && k < b.to; }));
    const meal = meals[0];
    const lanes = [
      { icon: "washing-machine", name: "Washer", w: win(2, any), none: "No 2-hour run ahead" },
      { icon: "plate", name: "Dishwasher", w: win(2, k => k < 17 || k >= 21), none: "No 2-hour run ahead" },
      { icon: "cooking-pot", name: meal ? meal.name : "Cooking", w: meal ? meal.w : null, word: meal ? meal.name + " " : undefined, none: "No meal time ahead" },
      { icon: "snowflake", name: "Air con", w: hot ? win(2, k => k >= 10 && k < 19) : null, word: hot ? "Pre-cool " : undefined, none: hot ? "No daytime hours ahead" : "Mild day, not needed" }];
    const bandOf = sc => (sc * 4 <= 1 ? "good" : sc * 4 <= 2 ? "mid" : "bad");
    // Small and medium answer one question: is now a good time, and till when (or when does it turn good)?
    // Binary: an hour is good when its grade is go. The strip is the next 12 hours with the good hours solid.
    const goodAt = x => x.band === "go", nowGood = now ? goodAt(now) : false;
    const flip = oh.findIndex((x, i) => i > 0 && goodAt(x) !== nowGood), flipAt = flip > 0 ? oh[flip].at : null;
    const verdict = !now ? "Waiting" : nowGood ? "Good now" : "Hold off";
    const turn12 = !now ? "for prices" : flipAt ? (nowGood ? "till " : "good from ") + hr(flipAt) : nowGood ? "for 12 hours" : "no good hour soon";
    const goStrip = (w, h) => ZStack({ align: "topLeading", width: w, height: h, label: "Next 12 hours. Good hours: " + (oh.filter(goodAt).map(x => hr(x.at)).join(", ") || "none") },
      oh.map((x, i) => Path({ d: [["M", (i + 0.1) / n12, 0.5], ["L", (i + 0.9) / n12, 0.5]], width: w, height: h, stroke: goodAt(x) ? INK : { color: INK, opacity: 0.14 }, lineWidth: h, lineCap: "butt", accentable: goodAt(x) })));
    if (f === "small") return root(VStack({ align: "leading", spacing: 0, padding: { top: bandH + 8, leading: 20, trailing: 20, bottom: 14 }, ...FULL },
      t(verdict, 20, "semibold", { height: 24, lineLimit: 1, contentTransition: "numericText" }),
      flipAt ? HStack({ spacing: 0, height: 20 }, t(nowGood ? "for " : "good in ", 15, "regular", { color: GRAY }), Text({ date: flipAt, style: "relative", font: 15, color: GRAY, lineLimit: 1 }))
        : t(turn12, 15, "regular", { color: GRAY, height: 20, lineLimit: 1 }),
      now ? HStack({ spacing: 4, height: 18 }, Icon("currency-dollar", { font: 13, weight: "bold", color: MUTED, label: "Price now" }), t(cents(now.price), 13, "regular", { color: GRAY, monospacedDigit: true }),
        Spacer({ minLength: 8, maxWidth: 10 }), Icon("leaf", { font: 13, weight: "bold", color: MUTED, label: "Renewable now" }), t((pct ?? "–") + "%", 13, "regular", { color: GRAY, monospacedDigit: true })) : null,
      Spacer({ minLength: 6 }),
      n12 ? goStrip(W - 40, 10) : null));
    // Medium: a 12-hour heat strip on the left (a $ row and a leaf row of hourly blocks, same thresholds, clock times every
    // 3 hours), the 2-hour half-hourly timetable on the right. The strip says where green comes later; the table says now.
    const h12 = hs.slice(0, 12), WORDS = { good: "good", mid: "fair", bad: "poor" };
    // Blocks come in groups of 3 hours with a wider gap between groups, so the gaps mark every 3 hours.
    const groups = [0, 3, 6, 9].filter(k => k < h12.length).map(k => h12.slice(k, k + 3));
    const stripRow = (icon, lvl, what) => HStack({ spacing: 5, height: 22 },
      Icon(icon, { font: 13, style: "bold", color: GRAY, width: 14, label: what }),
      groups.map(g => HStack({ spacing: 2, maxWidth: "infinity" }, g.map(x => RoundedRectangle({ radius: 3, fill: LIGHT[lvl(x)], height: 22, maxWidth: "infinity", accentable: true, opacity: lvl(x) === "mid" ? 0.75 : 1 })))));
    const strip = VStack({ align: "leading", spacing: 4, maxWidth: "infinity",
        label: "Next 12 hours. Price: " + h12.map(x => hr(x.at) + " " + WORDS[priceLvl(x)]).join(", ") + ". Mix: " + h12.map(x => hr(x.at) + " " + WORDS[mixLvl(x)]).join(", ") },
      stripRow("currency-dollar", priceLvl, "Price"), stripRow("leaf", mixLvl, "Renewable mix"),
      HStack({ spacing: 5 }, Spacer({ minLength: 14, maxWidth: 14 }), groups.map((g, i) =>
        t(i === 0 ? "Now" : hr(g[0].at), 13, "regular", { color: MUTED, lineLimit: 1, maxWidth: "infinity", frameAlign: "leading" }))));
    // What to run now: each appliance is lit (solid, green) when it's a good time, two-tone amber when it's okay with care,
    // and a faint outline when it should wait. The rules use the same hour grade as everything else.
    const g0 = now ? now.band : null;
    const RUN = { run: { style: "fill", color: INK, word: "good time to run" }, wait: { style: "regular", color: GRAY, word: "wait", opacity: 0.4 } };
    const kit = [
      ["washing-machine", "Washing machine, next 2 hours", washBand === "go" ? "run" : "wait"],
      ["plate", "Dishwasher, next 2 hours", washBand === "go" ? "run" : "wait"],
      ["snowflake", "Air con", hot && g0 !== "avoid" ? "run" : "wait"],
      ["cooking-pot", "Stove or oven, next hour", cookBand === "go" ? "run" : "wait"]];
    const kitIcon = ([icon, name, st]) => glyph(icon, { font: 22, style: RUN[st].style, color: RUN[st].color,
      opacity: RUN[st].opacity ?? 1, accentable: st !== "wait", width: 28, height: 28, label: name + ": " + RUN[st].word });
    const kitGrid = Grid({ hSpacing: 8, vSpacing: 8 }, GridRow(kitIcon(kit[0]), kitIcon(kit[1])), GridRow(kitIcon(kit[2]), kitIcon(kit[3])));
    // Medium: the verdict and the 12-hour strip on top, then each appliance with the start of its best window.
    // An icon is solid when that window starts now and is good; a time in grey is only the least bad option.
    const MED = [["Washer", lanes[0]], ["Dishes", lanes[1]], [meal ? meal.name : "Cooking", lanes[2], "–"], ["Air con", lanes[3], hot ? "–" : "mild"]];
    const cell = ([lab, L, none]) => { const w = L.w, ok = w && bandOf(w.s) === "good", runNow = ok && w.i === 0, when = !w ? (none ?? "–") : w.i === 0 ? "now" : hr(w.at);
      return HStack({ spacing: 6, height: 22, maxWidth: "infinity", label: L.name + ": " + (w ? (ok ? "good from " : "least bad at ") + when : L.none) },
        glyph(L.icon, { font: 17, style: runNow ? "fill" : "regular", color: runNow ? INK : GRAY, width: 20, height: 20, accentable: runNow }),
        t(lab, 13, "regular", { color: GRAY, lineLimit: 1 }), Spacer({ minLength: 4 }),
        t(when, 13, "semibold", { color: ok ? INK : GRAY, lineLimit: 1, fixedSize: true })); };
    if (f === "medium") return root(VStack({ align: "leading", spacing: 0, padding: { top: bandH + 4, leading: 20, trailing: 20, bottom: 12 }, ...FULL },
      now ? HStack({ spacing: 12, height: 26, maxWidth: "infinity" }, t(verdict + " " + turn12, 15, "semibold", { lineLimit: 1, minScale: 0.85, maxWidth: "infinity", frameAlign: "leading" }), n12 ? goStrip(112, 10) : null)
        : t("Waiting for the AEMO forecast.", 15, "medium", { height: 26, ...LEFT }),
      Spacer({ minLength: 6 }),
      now ? VStack({ spacing: 6 }, HStack({ spacing: 20 }, cell(MED[0]), cell(MED[1])), HStack({ spacing: 20 }, cell(MED[2]), cell(MED[3]))) : null));
    // Oura-style metrics: a large light-weight number over a small grey label.
    const metric = (value, label) => HStack({ align: "baseline", spacing: 5 }, t(value, 20, "light", { monospacedDigit: true, contentTransition: "numericText" }), t(label, 13, "regular", { color: GRAY }));
    const facts = now ? HStack({ spacing: 20, height: 26 }, metric(cents(now.price), "price now"), metric((pct ?? "–") + "%", "renewable")) : t(nowFacts, 13, "regular", { color: GRAY, height: 26 });
    const head = VStack({ align: "leading", spacing: 6, ...LEFT }, t(story, 15, "medium",
      { lineLimit: 2, minScale: 0.9, height: 46, frameAlign: "topLeading", ...LEFT }), facts);
    if (f === "extraWide") return root(HStack({ align: "top", spacing: 32, padding: { top: bandH + 12, leading: 20, trailing: 20, bottom: 20 }, ...FULL },
      VStack({ align: "leading", spacing: 12, ...FULL }, head, now ? rows() : null), VStack({ spacing: 4, ...FULL }, outlook(84, Math.floor((W - 72) / 2)))));
    // Large: one row on top: the price and the renewable share now (by their $ and leaf), then the 4 lit appliance icons.
    const iconMetric = (icon, value, what) => HStack({ align: "center", spacing: 4 }, Icon(icon, { font: 15, weight: "bold", color: GRAY, label: what }),
      t(value, 20, "light", { monospacedDigit: true, contentTransition: "numericText", lineLimit: 1, fixedSize: true }));
    // Extra large: the two numbers now, then price and grid mix as 2 bar charts on one 12-hour axis, then a lane per
    // appliance with a capsule over its best run in those 12 hours (washer and dishwasher 2 h, the next meal 1 h, AC pre-cool 2 h).
    const marks = h0 => Path({ d: [3, 6, 9].filter(k => k < n12).flatMap(k => [["M", k / n12, 0], ["L", k / n12, 1]]), width: cw, height: h0, stroke: MUTED, lineWidth: 1, dash: [2, 3], opacity: 0.6 });
    // Each lane: the capsule sits under its best hours, on the same axis as the charts; the label is pinned to the right
    // edge (left edge when the capsule itself runs late). A best window that still grades poor says so: "at best".
    const lane = L => { const w = L.w, poor = w && bandOf(w.s) !== "good";
      const txt = w ? (L.word ?? "") + (w.i === 0 ? (L.word ? "now" : "Now") : hr(w.at)) + (poor ? " at best" : "") : L.none;
      const late = w && cw * (w.i + w.d) / n12 > cw - txt.length * 7.2 - 10;
      return HStack({ spacing: 0, height: 34, label: L.name + ": " + (w ? "best " + txt : L.none) },
        glyph(L.icon, { font: 17, color: GRAY, width: GUT, frameAlign: "leading" }),
        ZStack({ align: "leading", width: cw, height: 34 },
          w ? Path({ d: [["M", (w.i + 0.22) / n12, 0.5], ["L", (w.i + w.d - 0.22) / n12, 0.5]], width: cw, height: 34, stroke: poor ? { color: GRAY, opacity: 0.35 } : INK, lineWidth: 14, lineCap: "round", accentable: !poor }) : null,
          t(txt, 13, "regular", { color: w ? INK : MUTED, width: cw, lineLimit: 1, frameAlign: !w || late ? "leading" : "trailing" }))); };
    const axis = HStack({ spacing: 0 }, Spacer({ minLength: GUT, maxWidth: GUT }), HStack({ spacing: 0, width: cw }, [0, 3, 6, 9].filter(k => k < n12).map(k =>
      t(k === 0 ? "Now" : hr(oh[k].at), 13, "regular", { color: MUTED, monospacedDigit: true, width: cw * Math.min(3, n12 - k) / n12, frameAlign: "leading", padding: { leading: k ? 3 : 0 } })), Spacer({ minLength: 0 })));
    // Large and extra large share one forecast: price as bars (their height is the price), the mix as a strip of
    // hourly blocks under them, both on one 12-hour axis with a dashed marker every 3 hours. No toggle, no headings:
    // the $ and the leaf in the gutter name the rows, as in medium.
    const priceBars = h => HStack({ spacing: 0 }, Icon("currency-dollar", { font: 15, weight: "bold", color: GRAY, width: GUT, frameAlign: "leading", label: "Price" }),
      ZStack({ align: "topLeading", width: cw, height: h },
        Chart({ type: "bar", data: oh.map((x, i) => ({ x: String(i), y: Math.round(x.price * 10) / 10, color: LIGHT[priceLvl(x)] })), xAxis: false, yAxis: false, barRadius: "capsule", barWidth: 0.55, width: cw, height: h,
          label: "Price, next 12 hours, peak " + cents(peak.price) + " at " + hr(peak.at) }), marks(h)));
    const mixStrip = HStack({ spacing: 0, height: 20 }, Icon("leaf", { font: 15, weight: "bold", color: GRAY, width: GUT, frameAlign: "leading", label: "Renewable mix" }),
      ZStack({ align: "topLeading", width: cw, height: 20 },
        ZStack({ align: "topLeading", width: cw, height: 20, label: "Mix, next 12 hours: " + oh.map(x => hr(x.at) + " " + (pctOf(x) ?? "–") + "%").join(", ") },
          oh.map((x, i) => Path({ d: [["M", (i + 0.1) / n12, 0.5], ["L", (i + 0.9) / n12, 0.5]], width: cw, height: 20, stroke: LIGHT[mixLvl(x)], lineWidth: 20, lineCap: "butt", accentable: true, opacity: mixLvl(x) === "mid" ? 0.75 : 1 }))), marks(20)));
    const topRow = (...rest) => HStack({ spacing: 0, height: 32, maxWidth: "infinity" }, iconMetric("currency-dollar", cents(now.price), "Price now"), Spacer({ minLength: 10, maxWidth: 18 }),
      iconMetric("leaf", (pct ?? "–") + "%", "Renewable now"), Spacer({ minLength: 12 }), ...rest);
    const card = (...kids) => root(VStack({ align: "leading", spacing: 0, padding: { top: bandH + 6, leading: 20, trailing: 20, bottom: 14 }, ...FULL }, kids));
    if (!now) return root(layer(t(lead, 15, "medium", LEFT), Spacer({ minLength: 0 })));
    if (f === "large") return card(topRow(HStack({ spacing: 8 }, kit.map(kitIcon))), Spacer({ minLength: 8, maxHeight: 12 }),
      priceBars(150), Spacer({ minLength: 6, maxHeight: 6 }), mixStrip, HStack({ height: 22 }, axis), Spacer({ minLength: 0 }));
    return card(topRow(t("Peak " + cents(peak.price) + " at " + hr(peak.at), 13, "regular", { color: GRAY, lineLimit: 1 })), Spacer({ minLength: 8, maxHeight: 12 }),
      priceBars(176), Spacer({ minLength: 6, maxHeight: 6 }), mixStrip, HStack({ height: 22 }, axis), Spacer({ minLength: 10, maxHeight: 16 }),
      VStack({ spacing: 0 }, lanes.map(lane)), Spacer({ minLength: 0 }));

  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const h = ctx.state.slots ? hours(ctx.state, ctx.now)[0] : null, b = h?.spike ? FLAGS.spike : h?.neg ? FLAGS.neg : BANDS[h ? h.band : "okay"];
      return VStack({ spacing: 0 }, Icon(b.icon, { font: 20, style: "fill", label: h ? b.word : "No prices" }), Text(h ? b.short : "–", { font: 13, weight: "semibold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const hs = ctx.state.slots ? hours(ctx.state, ctx.now) : [], h = hs[0], { best } = windows(hs);
      const hr = ms => new Intl.DateTimeFormat(ctx.locale, { hour: "numeric", timeZone: HOME_TZ }).format(new Date(ms)).replace(" ", "").toLowerCase();
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
        Text(h ? "Grid: " + (h.spike ? FLAGS.spike : h.neg ? FLAGS.neg : BANDS[h.band]).word : "Grid mood", { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6 }),
        Text(h ? cents(h.price) + "/kWh" + " · " + (pctOf(h) ?? "–") + "% renewable" : "Waiting for prices", { font: 15, lineLimit: 1, minScale: 0.6 }),
        Text(best ? "Best " + hr(best.at) + "–" + hr(best.end) : " ", { font: 15, color: "secondary", lineLimit: 1, minScale: 0.6 })); },
    inline: ctx => { const h = ctx.state.slots ? hours(ctx.state, ctx.now)[0] : null; return Text(!h ? "Grid mood" : h.spike ? "Price spike · " + cents(h.price) : h.neg ? "Paid to use power" : "Grid: " + BANDS[h.band].short + " · " + cents(h.price)); },
  },
};

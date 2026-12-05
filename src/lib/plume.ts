// Plume: a three-tier methane watch for the Golden Horseshoe, on real OpenStreetMap infrastructure.
//   Tier 1  a TROPOMI-like daily XCH4 grid (5.6 km cells) is screened for anomalies (robust z, connected components)
//   then    each anomaly is quantified (integrated mass enhancement, IME) and attributed with a Bayesian
//           forward model over every facility AND every kilometre of pipeline, instead of "nearest facility"
//   Tier 2  a high-resolution imager pass (50 m pixels) pins the plume origin and re-measures the rate
//   Tier 3  the nearest Geotab-connected fleet vehicle with a methane sensor drives a crosswind transect to confirm
// Scenes, winds, clouds and leaks are SIMULATED from a seeded model; the infrastructure is real.

export type Kind = 'landfill' | 'wastewater' | 'compressor' | 'gasplant' | 'pipeline' | 'refinery' | 'steel' | 'biogas';
export type LngLat = [number, number];
export type Facility = { id: number; name: string; kind: Kind; operator: string; pos: LngLat };
export type Pipeline = { op: string; sub: string; path: LngLat[] };
export type Town = { name: string; pos: LngLat; pop: number };
export type Region = { bbox: number[]; facilities: Facility[]; pipelines: Pipeline[]; towns: Town[]; lake: LngLat[] };

// ---------- geometry: local metres from the south-west corner ----------
export const LON0 = -80.4, LAT0 = 43.0;
export const KX = 80740, KY = 111000; // metres per degree at 43.5°N
export const toXY = (p: LngLat): [number, number] => [(p[0] - LON0) * KX, (p[1] - LAT0) * KY];
export const toLL = (x: number, y: number): LngLat => [LON0 + x / KX, LAT0 + y / KY];
export type Grid = { x0: number; y0: number; dx: number; dy: number; nx: number; ny: number };
export const G1: Grid = { x0: 0, y0: 0, dx: 0.07 * KX, dy: 0.05 * KY, nx: 20, ny: 20 }; // ≈5.65 × 5.55 km, TROPOMI-like
export const cellCenter = (g: Grid, c: number): [number, number] => [g.x0 + ((c % g.nx) + 0.5) * g.dx, g.y0 + (Math.floor(c / g.nx) + 0.5) * g.dy];
export const cellPoly = (g: Grid, c: number): LngLat[] => {
  const x = g.x0 + (c % g.nx) * g.dx, y = g.y0 + Math.floor(c / g.nx) * g.dy;
  return [toLL(x, y), toLL(x + g.dx, y), toLL(x + g.dx, y + g.dy), toLL(x, y + g.dy)];
};

// ---------- physics ----------
export const PPB_PER_KGM2 = 1.75e5; // 1 kg/m² of CH4 in a column of 356,500 mol/m² of dry air
export const GWP20 = 82.5; // IPCC AR6, fossil methane
export const BG_PPB = 1935;
export const SIGMA1 = 8; // ppb, tier-1 retrieval noise per cell
export const SIGMA2 = 30; // ppb, tier-2 imager noise per 60 m pixel
const sigY = (x: number) => 0.08 * x / Math.sqrt(1 + 0.0001 * x) + 25; // Briggs rural, Pasquill D
const sigZ = (x: number) => 0.06 * x / Math.sqrt(1 + 0.0015 * x) + 2;
// IME effective wind speeds, U_eff = a·U10 + b, fitted on synthetic plumes from this forward model
// (the same method Varon et al. 2018 use with large-eddy simulations). See plume.test.ts.
export let UEFF1 = { a: 0.242, b: 1.045 };
export let UEFF2 = { a: 0.328, b: 0.213 };
export function setUeff(t: 1 | 2, a: number, b: number) { if (t === 1) UEFF1 = { a, b }; else UEFF2 = { a, b }; }

export type Wind = { u: number; ux: number; uy: number; curl: number };
/** Column mass (kg) from a steady point source, deposited into a grid by marching down a meandering plume. */
export function deposit(field: Float32Array, g: Grid, sx: number, sy: number, qKgS: number, w: Wind, maxDist: number, step: number) {
  const perStep = (qKgS / w.u) * step;
  const cell = Math.min(g.dx, g.dy);
  let px = sx, py = sy, ux = w.ux, uy = w.uy;
  const turn = (w.curl * step) / 10000;
  const ct = Math.cos(turn), st = Math.sin(turn);
  for (let x = step / 2; x < maxDist; x += step) {
    px += ux * step; py += uy * step;
    const nux = ux * ct - uy * st; uy = ux * st + uy * ct; ux = nux;
    // spread the slice across ±3σ crosswind, finely enough that no grid cell is skipped
    const s = sigY(x), n = Math.min(60, Math.max(4, Math.ceil((3 * s) / (0.5 * cell))));
    let wsum = 0;
    for (let k = -n; k <= n; k++) wsum += Math.exp(-0.5 * ((3 * k) / n) ** 2);
    for (let k = -n; k <= n; k++) {
      const off = ((3 * k) / n) * s;
      const i = Math.floor((px - uy * off - g.x0) / g.dx), j = Math.floor((py + ux * off - g.y0) / g.dy);
      if (i >= 0 && j >= 0 && i < g.nx && j < g.ny) field[j * g.nx + i] += (perStep * Math.exp(-0.5 * ((3 * k) / n) ** 2)) / wsum;
    }
  }
}
export const toPpb = (field: Float32Array, g: Grid) => { const f = PPB_PER_KGM2 / (g.dx * g.dy); for (let i = 0; i < field.length; i++) field[i] *= f; return field; };
const plumeLength = (u: number) => Math.min(40000, u * 7200); // ~2 h of transport before the overpass

/** Ground-level concentration enhancement (ppm) at a point, Gaussian plume with ground reflection. */
export function groundPpm(px: number, py: number, sx: number, sy: number, qKgS: number, w: Wind, h = 3) {
  const dx = px - sx, dy = py - sy;
  const x = dx * w.ux + dy * w.uy, y = -dx * w.uy + dy * w.ux;
  if (x < 5) return 0;
  const sy_ = sigY(x) - 25 + 3, sz = sigZ(x), z = 2;
  const c = (qKgS / (2 * Math.PI * w.u * sy_ * sz)) * Math.exp(-(y * y) / (2 * sy_ * sy_)) * (Math.exp(-((z - h) ** 2) / (2 * sz * sz)) + Math.exp(-((z + h) ** 2) / (2 * sz * sz)));
  return (c / 0.01604 / 41.6) * 1e6;
}

/** Give OpenStreetMap's generic names ("Landfill", "Facility") a place: "Landfill · Milton". */
export function tidy(R: Region): Region {
  const near = (p: LngLat) => townOf(R, p);
  const GENERIC = /^(landfill|facility|wastewater plant|enbridge)$/i;
  for (const f of R.facilities) if (GENERIC.test(f.name.trim())) f.name = `${f.name === 'Facility' ? KIND_UI[f.kind].label : f.name} · ${near(f.pos)}`;
  return R;
}

export const townOf = (R: Region, p: LngLat) =>
  R.towns.reduce((a, t) => (Math.hypot((t.pos[0] - p[0]) * KX, (t.pos[1] - p[1]) * KY) < Math.hypot((a.pos[0] - p[0]) * KX, (a.pos[1] - p[1]) * KY) ? t : a)).name;

// ---------- randomness ----------
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => { const u = Math.max(1e-12, next()), v = next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  return { next, gauss, logn: (median: number, s: number) => median * Math.exp(s * gauss()) };
}

// ---------- sources ----------
export const KIND_UI: Record<Kind, { label: string; prior: number; chronic: number }> = {
  // prior: relative propensity for a large leak event; chronic: median steady emission, t/h
  compressor: { label: 'Compressor station', prior: 4, chronic: 0.25 },
  pipeline: { label: 'Gas station / valve site', prior: 2, chronic: 0.05 },
  landfill: { label: 'Landfill', prior: 2, chronic: 0.6 },
  refinery: { label: 'Refinery', prior: 2, chronic: 0.3 },
  gasplant: { label: 'Gas power / utility plant', prior: 1.5, chronic: 0.05 },
  steel: { label: 'Steel works', prior: 1, chronic: 0.4 },
  biogas: { label: 'Biogas plant', prior: 1.5, chronic: 0.1 },
  wastewater: { label: 'Wastewater plant', prior: 0.4, chronic: 0.08 },
};
export const PIPE_PRIOR = 0.08; // per pipeline sample point (every 1.5 km)
export type Source = { key: string; type: 'fac' | 'pipe'; ref: number; x: number; y: number; pos: LngLat; prior: number; label: string; kind: Kind | 'line' };
export function sources(R: Region): Source[] {
  const out: Source[] = R.facilities.map((f) => { const [x, y] = toXY(f.pos); return { key: `f${f.id}`, type: 'fac', ref: f.id, x, y, pos: f.pos, prior: KIND_UI[f.kind].prior, label: f.name, kind: f.kind }; });
  const W = G1.nx * G1.dx, H = G1.ny * G1.dy;
  R.pipelines.forEach((p, pi) => {
    let walked = 0, next = 750; // a sample every 1.5 km, starting 750 m in
    for (let k = 1; k < p.path.length; k++) {
      const [x1, y1] = toXY(p.path[k - 1]), [x2, y2] = toXY(p.path[k]);
      const L = Math.hypot(x2 - x1, y2 - y1);
      while (next <= walked + L) {
        const f = (next - walked) / L, x = x1 + (x2 - x1) * f, y = y1 + (y2 - y1) * f;
        if (x > 0 && y > 0 && x < W && y < H) out.push({ key: `p${pi}`, type: 'pipe', ref: pi, x, y, pos: toLL(x, y), prior: PIPE_PRIOR, label: `${p.op || 'Unlabelled'} ${p.sub} pipeline`, kind: 'line' });
        next += 1500;
      }
      walked += L;
    }
  });
  return out;
}

// ---------- the season ----------
export const DAYS = 90;
export const START = Date.UTC(2026, 8, 6); // 6 Sep 2026 → 4 Dec 2026
export const dayDate = (d: number) => new Date(START + d * 86400000);
export const fmtDate = (d: number) => dayDate(d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export type LeakEvent = { id: number; src: Source; q: number /* kg/h */; start: number; end: number; hero?: boolean };
export type Day = {
  d: number; wind: Wind; dirFrom: number; cf: number;
  valid: Uint8Array; obs: Float32Array; resid: Float32Array; z: Float32Array; sigma: number;
  active: LeakEvent[];
};
export type Candidate = { key: string; label: string; kind: Kind | 'line'; type: 'fac' | 'pipe'; ref: number; pos: LngLat; p: number; qFit: number; dist: number };
export type Detection = {
  id: number; day: number; cells: number[]; peakCell: number; zMax: number; centroid: LngLat;
  ime: number /* kg */; q: number /* kg/h */; qSig: number; post: Candidate[]; baseline: { id: number; name: string; dist: number } | null;
  dchi2: number; // matched-filter significance of the best plume model over "no plume"
  truth: { src: Source | null; q: number; event: LeakEvent | null; share: number };
};
export type Season = {
  region: Region; srcs: Source[]; chronic: Float64Array /* kg/h per facility */; reported: Float64Array /* t/yr per facility, simulated inventory */;
  events: LeakEvent[]; days: Day[]; detections: Detection[]; lakeMask: Uint8Array;
};

function inPoly(p: LngLat, poly: LngLat[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const windOf = (dirFrom: number, u: number, curl: number): Wind => {
  const toRad = ((dirFrom + 180) * Math.PI) / 180; // meteorological "from" → vector "toward"
  return { u, ux: Math.sin(toRad), uy: Math.cos(toRad), curl };
};

export function simulate(R: Region, seed = 2026): Season {
  const r = rng(seed);
  const srcs = sources(R);
  const N = G1.nx * G1.ny;
  const lakeMask = new Uint8Array(N);
  for (let c = 0; c < N; c++) { const [x, y] = cellCenter(G1, c); lakeMask[c] = inPoly(toLL(x, y), R.lake) ? 1 : 0; }

  // chronic emissions and what each facility would report (inventories run low; events go unreported)
  const chronic = new Float64Array(R.facilities.length), reported = new Float64Array(R.facilities.length);
  R.facilities.forEach((f, i) => {
    chronic[i] = r.logn(KIND_UI[f.kind].chronic * 1000, 0.7);
    const under = f.kind === 'wastewater' ? 0.6 + 0.4 * r.next() : f.kind === 'landfill' ? 0.45 + 0.45 * r.next() : 0.3 + 0.5 * r.next();
    reported[i] = (chronic[i] * under * 8760) / 1000;
  });

  // leak events: Poisson per source per day, heavy-tailed rates, multi-day durations
  const events: LeakEvent[] = [];
  const BASE = 0.0008;
  for (let d = 0; d < DAYS - 6; d++) for (const s of srcs) {
    if (r.next() < BASE * s.prior) {
      const dur = 1 + Math.floor(-Math.log(Math.max(1e-9, r.next())) * 3);
      events.push({ id: events.length, src: s, q: Math.min(60000, r.logn(6000, 0.85)), start: d, end: Math.min(DAYS - 1, d + dur - 1) });
    }
  }
  // the scenario this demo opens on: a pipeline rupture in Milton, the last five days of the season
  const hx = toXY([-79.83, 43.505]);
  const pipePts = srcs.filter((s) => s.type === 'pipe');
  const hero = pipePts.reduce((a, b) => (Math.hypot(b.x - hx[0], b.y - hx[1]) < Math.hypot(a.x - hx[0], a.y - hx[1]) ? b : a));
  events.push({ id: events.length, src: hero, q: 14500, start: DAYS - 5, end: DAYS - 1, hero: true });

  const days: Day[] = [];
  for (let d = 0; d < DAYS; d++) {
    const last = d === DAYS - 1;
    const dirFrom = last ? 238 : (250 + 55 * r.gauss() + 360) % 360;
    const u = last ? 4.6 : Math.min(11, Math.max(1.6, r.logn(4.5, 0.4)));
    const wind = windOf(dirFrom, u, last ? 1.2 : 2.5 * r.gauss());
    const cf = last ? 0.3 : Math.min(0.97, Math.max(0.1, 0.62 + 0.25 * r.gauss()));
    // clouds: smooth value noise, cloudy where it falls under the day's cloud-fraction quantile
    const coarse = Array.from({ length: 36 }, () => r.next());
    const v = new Float64Array(N);
    for (let c = 0; c < N; c++) {
      const gx = ((c % G1.nx) / (G1.nx - 1)) * 5, gy = (Math.floor(c / G1.nx) / (G1.ny - 1)) * 5;
      const i = Math.min(4, Math.floor(gx)), j = Math.min(4, Math.floor(gy)), fx = gx - i, fy = gy - j;
      v[c] = coarse[j * 6 + i] * (1 - fx) * (1 - fy) + coarse[j * 6 + i + 1] * fx * (1 - fy) + coarse[(j + 1) * 6 + i] * (1 - fx) * fy + coarse[(j + 1) * 6 + i + 1] * fx * fy + 0.15 * r.next();
    }
    if (last) for (let c = 0; c < N; c++) { const [x, y] = cellCenter(G1, c); if (Math.hypot(x - hero.x - 15000, y - hero.y - 5000) < 30000) v[c] += 2; }
    const thr = [...v].sort((a, b) => a - b)[Math.floor(cf * (N - 1))];
    const valid = new Uint8Array(N);
    for (let c = 0; c < N; c++) valid[c] = v[c] > thr && !lakeMask[c] ? 1 : 0;

    const active = events.filter((e) => e.start <= d && e.end >= d);
    const mass = new Float32Array(N);
    R.facilities.forEach((f, i) => { const [x, y] = toXY(f.pos); deposit(mass, G1, x, y, chronic[i] / 3600, wind, plumeLength(u), 250); });
    for (const e of active) deposit(mass, G1, e.src.x, e.src.y, e.q / 3600, wind, plumeLength(u), 250);
    toPpb(mass, G1);
    const off = 4 * r.gauss();
    const obs = new Float32Array(N).fill(NaN);
    for (let c = 0; c < N; c++) {
      if (!valid[c]) continue;
      const [, y] = cellCenter(G1, c);
      obs[c] = BG_PPB + off + 6 * (y / 111000) + mass[c] + SIGMA1 * r.gauss();
    }
    const { resid, z, sigma } = standardise(obs, valid);
    days.push({ d, wind, dirFrom, cf, valid, obs, resid, z, sigma, active });
  }
  const S: Season = { region: R, srcs, chronic, reported, events, days, detections: [], lakeMask };
  for (const day of days) for (const det of detect(day)) { const D = finish(S, day, det, S.detections.length); if (D.dchi2 >= DCHI2_MIN) S.detections.push(D); }
  return S;
}

/** Remove a robust planar background and express each cell as a robust z-score. */
function standardise(obs: Float32Array, valid: Uint8Array) {
  const N = obs.length, idx: number[] = [];
  for (let c = 0; c < N; c++) if (valid[c]) idx.push(c);
  const resid = new Float32Array(N).fill(NaN), z = new Float32Array(N).fill(NaN);
  if (idx.length < 12) return { resid, z, sigma: SIGMA1 };
  let use = idx, coef = [0, 0, 0];
  for (let it = 0; it < 2; it++) {
    // least squares b0 + b1·i + b2·j
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
    for (const c of use) { const row = [1, c % G1.nx, Math.floor(c / G1.nx)]; for (let p = 0; p < 3; p++) { b[p] += row[p] * obs[c]; for (let q = 0; q < 3; q++) A[p][q] += row[p] * row[q]; } }
    coef = solve3(A, b);
    const res = idx.map((c) => obs[c] - (coef[0] + coef[1] * (c % G1.nx) + coef[2] * Math.floor(c / G1.nx)));
    const med = median(res), mad = median(res.map((x) => Math.abs(x - med))) * 1.4826;
    use = idx.filter((_, k) => Math.abs(res[k] - med) < 2 * mad);
  }
  const res = idx.map((c) => obs[c] - (coef[0] + coef[1] * (c % G1.nx) + coef[2] * Math.floor(c / G1.nx)));
  const med = median(res), sigma = Math.max(3, median(res.map((x) => Math.abs(x - med))) * 1.4826);
  idx.forEach((c, k) => { resid[c] = res[k] - med; z[c] = (res[k] - med) / sigma; });
  return { resid, z, sigma };
}
function solve3(A: number[][], b: number[]) {
  const M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < 3; i++) {
    let p = i; for (let k = i + 1; k < 3; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    [M[i], M[p]] = [M[p], M[i]];
    if (Math.abs(M[i][i]) < 1e-9) return [median(b), 0, 0];
    for (let k = 0; k < 3; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let q = i; q < 4; q++) M[k][q] -= f * M[i][q]; }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}
export const median = (a: ArrayLike<number>) => { const s = Array.from(a).sort((x, y) => x - y); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };

/** Seeded region growing: z ≥ 3 seeds, 8-connected cells with z ≥ 1.5. */
export const Z_SEED = 3, Z_GROW = 1.5;
export function detect(day: Day) {
  const N = G1.nx * G1.ny, seen = new Uint8Array(N), out: Array<{ cells: number[]; peak: number; zMax: number }> = [];
  const order = Array.from({ length: N }, (_, c) => c).filter((c) => day.z[c] >= Z_SEED).sort((a, b) => day.z[b] - day.z[a]);
  for (const s of order) {
    if (seen[s]) continue;
    const cells: number[] = [], stack = [s]; seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!; cells.push(c);
      const i = c % G1.nx, j = Math.floor(c / G1.nx);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const a = i + di, b = j + dj, n = b * G1.nx + a;
        if (a < 0 || b < 0 || a >= G1.nx || b >= G1.ny || seen[n] || !(day.z[n] >= Z_GROW)) continue;
        seen[n] = 1; stack.push(n);
      }
    }
    const zMax = day.z[s];
    if ((cells.length >= 2 && zMax >= Z_SEED) || zMax >= 4.5) out.push({ cells, peak: s, zMax });
  }
  return out;
}

/** IME → rate: Q = U_eff · IME / L, with L = √(plume area). */
export function imeRate(resid: Float32Array, cells: number[], g: Grid, u: number, ueff: { a: number; b: number }, sigma: number) {
  let ppbA = 0;
  for (const c of cells) ppbA += Math.max(0, resid[c]);
  const area = cells.length * g.dx * g.dy;
  const ime = (ppbA * g.dx * g.dy) / PPB_PER_KGM2; // kg
  const L = Math.sqrt(area);
  const q = ((ueff.a * u + ueff.b) * ime) / L * 3600;
  const relNoise = (sigma * Math.sqrt(cells.length)) / Math.max(1e-6, ppbA);
  const qSig = q * Math.sqrt(relNoise ** 2 + 0.25 ** 2 + 0.15 ** 2); // retrieval noise, wind (25%), U_eff model (15%)
  return { ime, q, qSig };
}

function window(cells: number[], pad: number, valid: Uint8Array) {
  let i0 = 99, i1 = -1, j0 = 99, j1 = -1;
  for (const c of cells) { const i = c % G1.nx, j = Math.floor(c / G1.nx); i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
  const out: number[] = [];
  for (let j = Math.max(0, j0 - pad); j <= Math.min(G1.ny - 1, j1 + pad); j++) for (let i = Math.max(0, i0 - pad); i <= Math.min(G1.nx - 1, i1 + pad); i++) { const c = j * G1.nx + i; if (valid[c]) out.push(c); }
  return out;
}

/** Bayesian attribution: each candidate's forward plume is scaled to the data; posterior ∝ prior · likelihood. */
export const DCHI2_MIN = 25;
export function attribute(S: Season, day: Day, cells: number[], centroid: [number, number]): { cands: Candidate[]; dchi2: number } {
  const win = window(cells, 3, day.valid);
  const N = G1.nx * G1.ny, f = new Float32Array(N);
  const s2 = (2 * day.sigma) ** 2; // noise inflated ×2 for forward-model error
  const scored: Array<{ s: Source; lp: number; q: number }> = [];
  let ssr0 = 0, ssrBest = Infinity;
  for (const c of win) ssr0 += day.resid[c] ** 2;
  for (const s of S.srcs) {
    const dist = Math.hypot(s.x - centroid[0], s.y - centroid[1]);
    if (dist > 45000) continue;
    f.fill(0);
    deposit(f, G1, s.x, s.y, 1, day.wind, plumeLength(day.wind.u), 250);
    toPpb(f, G1);
    let fr = 0, ff = 0;
    for (const c of win) { fr += f[c] * day.resid[c]; ff += f[c] * f[c]; }
    if (ff < 1e-6) continue;
    const a = Math.max(0, fr / ff);
    let ssr = 0;
    for (const c of win) ssr += (day.resid[c] - a * f[c]) ** 2;
    ssrBest = Math.min(ssrBest, ssr);
    scored.push({ s, lp: Math.log(s.prior) - ssr / (2 * s2), q: a * 3600 });
  }
  if (!scored.length) return { cands: [], dchi2: 0 };
  const mx = Math.max(...scored.map((x) => x.lp));
  let Z = 0;
  for (const x of scored) Z += Math.exp(x.lp - mx);
  // group pipeline points by pipeline (posterior summed), placing the group at its most probable point
  const groups = new Map<string, Candidate & { best: number }>();
  for (const x of scored) {
    const p = Math.exp(x.lp - mx) / Z;
    const dist = Math.hypot(x.s.x - centroid[0], x.s.y - centroid[1]);
    const g = groups.get(x.s.key);
    if (!g) { groups.set(x.s.key, { key: x.s.key, label: x.s.label, kind: x.s.kind, type: x.s.type, ref: x.s.ref, pos: x.s.pos, p, qFit: x.q, dist, best: p }); continue; }
    g.p += p;
    if (p > g.best) Object.assign(g, { best: p, pos: x.s.pos, qFit: x.q, dist });
  }
  const cands = [...groups.values()].map(({ key, label, kind, type, ref, pos, p, qFit, dist }) => ({ key, label, kind, type, ref, pos, p, qFit, dist })).sort((a, b) => b.p - a.p).slice(0, 8);
  return { cands, dchi2: (ssr0 - ssrBest) / day.sigma ** 2 };
}

function finish(S: Season, day: Day, det: { cells: number[]; peak: number; zMax: number }, id: number): Detection {
  let wx = 0, wy = 0, w = 0;
  for (const c of det.cells) { const [x, y] = cellCenter(G1, c), v = Math.max(0, day.resid[c]); wx += x * v; wy += y * v; w += v; }
  const cen: [number, number] = [wx / w, wy / w];
  const { ime, q, qSig } = imeRate(day.resid, det.cells, G1, day.wind.u, UEFF1, day.sigma);
  const { cands: post, dchi2 } = attribute(S, day, det.cells, cen);
  // the Unit8 baseline: the facility nearest the anomaly's strongest cell
  const [px, py] = cellCenter(G1, det.peak);
  let baseline: Detection['baseline'] = null;
  for (const f of S.region.facilities) { const [x, y] = toXY(f.pos), d = Math.hypot(x - px, y - py); if (!baseline || d < baseline.dist) baseline = { id: f.id, name: f.name, dist: d }; }
  return { id, day: day.d, cells: det.cells, peakCell: det.peak, zMax: det.zMax, centroid: toLL(cen[0], cen[1]), ime, q, qSig, post, baseline, dchi2, truth: truthOf(S, day, det.cells) };
}

/** Ground truth for validation only: which simulated source (a leak event or a chronic super-emitter) made this anomaly. */
function truthOf(S: Season, day: Day, cells: number[]): Detection['truth'] {
  let total = 0;
  for (const c of cells) total += Math.max(0, day.resid[c]);
  const [cx, cy] = cellCenter(G1, cells[0]);
  const N = G1.nx * G1.ny, f = new Float32Array(N);
  const cand: Array<{ src: Source; q: number; event: LeakEvent | null }> = day.active.map((e) => ({ src: e.src, q: e.q, event: e }));
  S.region.facilities.forEach((fa, i) => { const src = S.srcs[i]; if (Math.hypot(src.x - cx, src.y - cy) < 50000) cand.push({ src, q: S.chronic[i], event: null }); });
  let best: (typeof cand)[number] | null = null, bestV = 0;
  for (const k of cand) {
    f.fill(0); deposit(f, G1, k.src.x, k.src.y, k.q / 3600, day.wind, plumeLength(day.wind.u), 250); toPpb(f, G1);
    let v = 0; for (const c of cells) v += f[c];
    if (v > bestV) { bestV = v; best = k; }
  }
  const share = total > 0 ? bestV / total : 0;
  return share >= 0.35 && best ? { src: best.src, q: best.q, event: best.event, share } : { src: null, q: 0, event: null, share };
}

export const sameSource = (c: Candidate | undefined, src: Source | null) =>
  !!c && !!src && (src.type === 'fac' ? c.type === 'fac' && c.ref === src.ref : c.type === 'pipe' && c.ref === src.ref && Math.hypot((c.pos[0] - src.pos[0]) * KX, (c.pos[1] - src.pos[1]) * KY) < 4000);

// ---------- tier 2: high-resolution imager ----------
export const G2N = 200, G2D = 60; // a 12 × 12 km scene at 60 m, like EMIT or Carbon Mapper
export type Tier2 = { g: Grid; enh: Float32Array; mask: Uint8Array; q: number; qSig: number; origin: LngLat; errM: number | null; detected: boolean; bounds: [LngLat, LngLat] };
export function tier2(S: Season, day: Day, at: LngLat, seed: number, truthSrc?: Source | null): Tier2 {
  const r = rng(seed);
  const [cx, cy] = toXY(at), w = day.wind;
  const half = (G2N * G2D) / 2;
  const g: Grid = { x0: cx + w.ux * 3000 - half, y0: cy + w.uy * 3000 - half, dx: G2D, dy: G2D, nx: G2N, ny: G2N };
  const mass = new Float32Array(G2N * G2N);
  const reach = (x: number, y: number) => x > g.x0 - 6000 && x < g.x0 + G2N * G2D + 1000 && y > g.y0 - 6000 && y < g.y0 + G2N * G2D + 1000;
  S.region.facilities.forEach((f, i) => { const [x, y] = toXY(f.pos); if (reach(x, y)) deposit(mass, g, x, y, S.chronic[i] / 3600, w, 12000, 20); });
  for (const e of day.active) if (reach(e.src.x, e.src.y)) deposit(mass, g, e.src.x, e.src.y, e.q / 3600, w, 12000, 20);
  toPpb(mass, g);
  const enh = new Float32Array(G2N * G2N);
  for (let i = 0; i < enh.length; i++) enh[i] = mass[i] + SIGMA2 * r.gauss();
  // smooth 5×5, threshold, keep the component holding the strongest smoothed pixel
  const sm = new Float32Array(enh.length);
  for (let j = 0; j < G2N; j++) for (let i = 0; i < G2N; i++) {
    let s = 0, n = 0;
    for (let b = Math.max(0, j - 2); b <= Math.min(G2N - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(G2N - 1, i + 2); a++) { s += enh[b * G2N + a]; n++; }
    sm[j * G2N + i] = s / n;
  }
  const thr = 2.5 * (SIGMA2 / 5);
  let peak = 0; for (let i = 1; i < sm.length; i++) if (sm[i] > sm[peak]) peak = i;
  const mask = new Uint8Array(enh.length);
  const detected = sm[peak] > 4.5 * (SIGMA2 / 5);
  const cells: number[] = [];
  if (detected) {
    const stack = [peak]; mask[peak] = 1;
    while (stack.length) {
      const c = stack.pop()!; cells.push(c);
      const i = c % G2N, j = Math.floor(c / G2N);
      for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) { const n = b * G2N + a; if (a >= 0 && b >= 0 && a < G2N && b < G2N && !mask[n] && sm[n] > thr) { mask[n] = 1; stack.push(n); } }
    }
  }
  // origin: downstream of a point source the crosswind-integrated column is flat (= Q/U) and upstream it is zero,
  // so fit a step to the along-plume profile through the smoothed peak, then centre it crosswind
  let origin: LngLat = at;
  if (detected) {
    const [px, py] = cellCenter(g, peak);
    const BIN = 50, A0 = -3000, NB = 120, HALF = 350;
    const prof = new Float64Array(NB), lat = new Float64Array(NB), latW = new Float64Array(NB);
    for (let c = 0; c < enh.length; c++) {
      const [x, y] = cellCenter(g, c);
      const a = (x - px) * w.ux + (y - py) * w.uy, cw = -(x - px) * w.uy + (y - py) * w.ux;
      const b = Math.floor((a - A0) / BIN);
      if (b < 0 || b >= NB || Math.abs(cw) > HALF) continue;
      prof[b] += enh[c];
      if (enh[c] > 0) { lat[b] += cw * enh[c]; latW[b] += enh[c]; }
    }
    let bestK = 0, bestE = Infinity;
    for (let k = 4; k < NB - 4; k++) {
      let m = 0; for (let b = k; b < NB; b++) m += prof[b]; m /= NB - k;
      let e = 0; for (let b = 0; b < NB; b++) e += (prof[b] - (b >= k ? m : 0)) ** 2;
      if (e < bestE) { bestE = e; bestK = k; }
    }
    let lw = 0, lv = 0; for (let b = bestK; b < Math.min(NB, bestK + 6); b++) { lv += lat[b]; lw += latW[b]; }
    const a0 = A0 + bestK * BIN, c0 = lw ? lv / lw : 0;
    origin = toLL(px + w.ux * a0 - w.uy * c0, py + w.uy * a0 + w.ux * c0);
  }
  const { q, qSig } = detected ? imeRate(enh, cells, g, w.u, UEFF2, SIGMA2) : { q: 0, qSig: 0 };
  const errM = truthSrc ? Math.hypot((origin[0] - truthSrc.pos[0]) * KX, (origin[1] - truthSrc.pos[1]) * KY) : null;
  return { g, enh, mask, q, qSig, origin, errM, detected, bounds: [toLL(g.x0, g.y0), toLL(g.x0 + G2N * G2D, g.y0 + G2N * G2D)] };
}

/** Where to point the imager: the posterior-weighted centre of the tier-1 candidates. */
export function taskPoint(d: Detection): LngLat {
  let x = 0, y = 0, w = 0;
  for (const c of d.post) { const [a, b] = toXY(c.pos); x += a * c.p; y += b * c.p; w += c.p; }
  return w ? toLL(x / w, y / w) : d.centroid;
}
export type Asset = { type: 'fac' | 'pipe' | 'none'; ref: number; label: string; kind: Kind | 'line' | 'unknown'; dist: number; pos: LngLat };
/** Final attribution: snap the imager's plume origin to the nearest facility or pipeline segment. */
export function snap(R: Region, at: LngLat, maxM = 400): Asset {
  const [x, y] = toXY(at);
  let best: Asset = { type: 'none', ref: -1, label: 'Unlisted source', kind: 'unknown', dist: Infinity, pos: at };
  for (const f of R.facilities) { const [a, b] = toXY(f.pos), d = Math.hypot(a - x, b - y) - 150; if (d < best.dist) best = { type: 'fac', ref: f.id, label: f.name, kind: f.kind, dist: Math.max(0, d), pos: f.pos }; }
  R.pipelines.forEach((p, pi) => {
    for (let k = 1; k < p.path.length; k++) {
      const [x1, y1] = toXY(p.path[k - 1]), [x2, y2] = toXY(p.path[k]);
      const L2 = (x2 - x1) ** 2 + (y2 - y1) ** 2, t = L2 ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / L2)) : 0;
      const px = x1 + t * (x2 - x1), py = y1 + t * (y2 - y1), d = Math.hypot(px - x, py - y);
      if (d < best.dist) best = { type: 'pipe', ref: pi, label: `${p.op || 'Unlabelled'} ${p.sub} pipeline`, kind: 'line', dist: d, pos: toLL(px, py) };
    }
  });
  return best.dist <= maxM ? best : { type: 'none', ref: -1, label: 'Unlisted source', kind: 'unknown', dist: best.dist, pos: at };
}
export const assetIs = (a: Asset, src: Source | null) => !!src && a.type === src.type && a.ref === src.ref;

// ---------- tier 3: Geotab fleet confirmation ----------
export type Vehicle = { id: string; unit: string; pos: LngLat; sensor: boolean };
export function fleet(R: Region, seed = 7): Vehicle[] {
  const r = rng(seed), out: Vehicle[] = [];
  const UNITS = ['Region public works', 'Utility field crew', 'Municipal transit supervisor', 'Water & wastewater crew', 'Contractor van'];
  const tot = R.towns.reduce((s, t) => s + t.pop, 0);
  for (let k = 0; k < 90; k++) {
    let u = r.next() * tot, t = R.towns[0];
    for (const tw of R.towns) { u -= tw.pop; if (u <= 0) { t = tw; break; } }
    const s = 2500 + 3000 * Math.sqrt(t.pop / 500000);
    const [x, y] = toXY(t.pos);
    out.push({ id: `b${(0x3a10 + k * 37).toString(16).toUpperCase()}`, unit: UNITS[Math.floor(r.next() * UNITS.length)], pos: toLL(x + s * r.gauss(), y + s * r.gauss()), sensor: r.next() < 0.35 });
  }
  return out;
}
export type Tier3 = { v: Vehicle; etaMin: number; km: number; range: number; transect: Array<{ s: number; ppm: number; pos: LngLat }>; pin: LngLat; errM: number | null; peak: number; confirmed: boolean; line: [LngLat, LngLat] };
export function tier3(S: Season, day: Day, origin: LngLat, vehicles: Vehicle[], seed: number, truthSrc?: Source | null): Tier3 {
  const r = rng(seed), w = day.wind;
  const [ox, oy] = toXY(origin);
  const D = 900; // drive the crosswind road ~900 m downwind
  const mx = ox + w.ux * D, my = oy + w.uy * D;
  const cand = vehicles.filter((v) => v.sensor).map((v) => { const [x, y] = toXY(v.pos); const km = (Math.hypot(x - mx, y - my) * 1.35) / 1000; return { v, km, eta: (km / 42) * 60 + 4 }; }).sort((a, b) => a.eta - b.eta)[0];
  const transect: Tier3['transect'] = [];
  let peak = 0, cs = 0, cw = 0;
  for (let k = -40; k <= 40; k++) {
    const s = k * 40, px = mx - w.uy * s, py = my + w.ux * s;
    let ppm = 0;
    S.region.facilities.forEach((f, i) => { const [x, y] = toXY(f.pos); if (Math.hypot(x - px, y - py) < 8000) ppm += groundPpm(px, py, x, y, S.chronic[i] / 3600, w); });
    for (const e of day.active) if (Math.hypot(e.src.x - px, e.src.y - py) < 8000) ppm += groundPpm(px, py, e.src.x, e.src.y, e.q / 3600, w);
    ppm = Math.max(0, ppm + 0.03 * r.gauss());
    transect.push({ s, ppm: 2.02 + ppm, pos: toLL(px, py) });
    peak = Math.max(peak, ppm);
    if (ppm > 0.1) { cs += s * ppm; cw += ppm; }
  }
  const sc = cw ? cs / cw : 0;
  // the plume's crosswind width on the road says how far upwind the source is (σy grows with distance)
  let vv = 0; for (const t of transect) { const e = t.ppm - 2.02; if (e > 0.1) vv += (t.s - sc) ** 2 * e; }
  const width = cw ? Math.sqrt(vv / cw) : 0;
  let lo = 5, hi = 20000;
  for (let it = 0; it < 50; it++) { const mid = (lo + hi) / 2; if (sigY(mid) - 22 < width) lo = mid; else hi = mid; }
  const range = width > 0 ? lo : D;
  const pin = toLL(mx - w.uy * sc - w.ux * range, my + w.ux * sc - w.uy * range);
  const errM = truthSrc ? Math.hypot((pin[0] - truthSrc.pos[0]) * KX, (pin[1] - truthSrc.pos[1]) * KY) : null;
  return { v: cand.v, etaMin: cand.eta, km: cand.km, range, transect, pin, errM, peak, confirmed: peak > 0.5, line: [transect[0].pos, transect[transect.length - 1].pos] };
}

// ---------- impact ----------
export function people(R: Region, p: LngLat, radiusM = 3000) {
  const [x, y] = toXY(p);
  let dens = 0; // people per m², each town a Gaussian blob
  for (const t of R.towns) {
    const [tx, ty] = toXY(t.pos), s = 2500 + 3000 * Math.sqrt(t.pop / 500000);
    dens += (t.pop / (2 * Math.PI * s * s)) * Math.exp(-((x - tx) ** 2 + (y - ty) ** 2) / (2 * s * s));
  }
  return dens * Math.PI * radiusM * radiusM;
}
export function impact(R: Region, qKgH: number, at: LngLat, kind: Kind | 'line') {
  const tCO2eDay = (qKgH * 24 * GWP20) / 1000;
  const cars = tCO2eDay / 4.6; // each day of leaking ≈ this many cars' CO₂ for a whole year (4.6 t each)
  const pop = people(R, at);
  const safety = kind === 'line' || kind === 'compressor' || kind === 'pipeline' ? 1 : kind === 'landfill' ? 0.3 : 0.5;
  const score = Math.min(100, 38 * Math.log10(1 + tCO2eDay / 50) + 22 * Math.log10(1 + pop / 2000) / 2 + 25 * safety);
  return { tCO2eDay, cars, pop, safety, score, tier: score >= 70 ? 'P1' : score >= 45 ? 'P2' : 'P3' };
}

// ---------- facility scorecard (tier-2 survey of every facility once) ----------
export type Score = { f: Facility; measured: number | null /* t/yr */; reported: number; events: number; eventT: number; gap: number | null; overlap: { name: string; dist: number } | null };
export function scorecard(S: Season): Score[] { return S.region.facilities.map((f, i) => scoreOne(S, f, i)); }
/** One facility's survey (≈15 ms): callers can spread these over frames. */
export function scoreOne(S: Season, f: Facility, i: number): Score {
  const clear = S.days.filter((d) => d.cf < 0.5);
  {
    // three passes on different clear days (different winds), median rate: a neighbour's plume rarely lines up twice
    const src = S.srcs.find((s) => s.key === `f${f.id}`)!;
    const qs = [0, 1, 2].map((k) => {
      const day = clear[(f.id * 7 + k * 11) % clear.length];
      const t = tier2(S, { ...day, active: [] }, f.pos, 1000 + f.id * 3 + k, src);
      return t.detected && t.errM! < 400 ? t.q : 0;
    }).sort((a, b) => a - b);
    const near = qs[1] > 0;
    const t2 = { q: qs[1] };
    const evs = S.detections.filter((d) => d.post[0]?.key === `f${f.id}` && d.post[0].p > 0.5);
    const eventT = evs.reduce((s, d) => s + (d.q * 24) / 1000, 0);
    const measured = near ? (t2.q * 8760) / 1000 + eventT : eventT > 0 ? eventT : null;
    // another site this close shares the airshed: the 60 m pass can't fully separate their plumes
    let overlap: Score['overlap'] = null;
    for (const o of S.region.facilities) {
      if (o === f) continue;
      const d = Math.hypot((o.pos[0] - f.pos[0]) * KX, (o.pos[1] - f.pos[1]) * KY);
      if (d < 1500 && (!overlap || d < overlap.dist)) overlap = { name: o.name, dist: d };
    }
    return { f, measured, reported: S.reported[i], events: evs.length, eventT, gap: measured != null ? measured / S.reported[i] : null, overlap };
  }
}

// ---------- validation against the simulation's ground truth ----------
export function validate(S: Season) {
  const tp = S.detections.filter((d) => d.truth.src);
  const ours = tp.filter((d) => sameSource(d.post[0], d.truth.src)).length;
  const base = tp.filter((d) => d.truth.src!.type === 'fac' && d.baseline?.id === d.truth.src!.ref).length;
  const t2 = tp.map((d) => tier2(S, S.days[d.day], taskPoint(d), 500 + d.id, d.truth.src));
  const final = tp.filter((d, k) => t2[k].detected && assetIs(snap(S.region, t2[k].origin), d.truth.src)).length;
  const t2Err = median(t2.filter((t) => t.detected).map((t) => t.errM!));
  const t2Q = median(tp.map((d, k) => t2[k].q / d.truth.q).filter((x) => x > 0));
  const qErr = tp.map((d) => d.q / d.truth.q);
  // recall by leak size over every event-day where the source cell was cloud-free
  const bins = [0, 3000, 6000, 10000, 20000, Infinity].map((v, k, a) => ({ lo: v, hi: a[k + 1] })).slice(0, 5);
  const obs = bins.map(() => ({ n: 0, hit: 0 }));
  for (const day of S.days) for (const e of day.active) {
    const c = Math.floor(e.src.y / G1.dy) * G1.nx + Math.floor(e.src.x / G1.dx);
    if (c < 0 || c >= G1.nx * G1.ny || !day.valid[c]) continue;
    const b = bins.findIndex((x) => e.q >= x.lo && e.q < x.hi);
    obs[b].n++;
    if (S.detections.some((d) => d.day === day.d && d.truth.event?.id === e.id)) obs[b].hit++;
  }
  return {
    detections: S.detections.length, truePos: tp.length, falsePos: S.detections.length - tp.length,
    events: tp.filter((d) => d.truth.event).length, chronic: tp.filter((d) => !d.truth.event).length,
    attrOurs: tp.length ? ours / tp.length : 0, attrBase: tp.length ? base / tp.length : 0, attrFinal: tp.length ? final / tp.length : 0,
    t2ErrMedian: t2Err, t2QMedianRatio: t2Q,
    pipelineLeaks: tp.filter((d) => d.truth.src!.type === 'pipe').length,
    qMedianRatio: median(qErr), qWithin50: qErr.filter((x) => x > 0.5 && x < 1.5).length / Math.max(1, qErr.length),
    recall: bins.map((b, k) => ({ ...b, ...obs[k] })),
  };
}

export const fmt = (v: number, d = 0) => v.toLocaleString('en-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtQ = (kgH: number) => (kgH >= 1000 ? `${fmt(kgH / 1000, 1)} t/h` : `${fmt(kgH)} kg/h`);
export const compass = (deg: number) => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];

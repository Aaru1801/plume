// npm test: calibrate U_eff on synthetic plumes, then check the season's detection, attribution and quantification.
import { readFileSync } from 'node:fs';
import {
  simulate, validate, tier2, tier3, fleet, scorecard, impact, detect, imeRate, deposit, toPpb, rng, cellCenter,
  G1, SIGMA1, UEFF1, UEFF2, setUeff, sameSource, tidy, snap, assetIs, taskPoint, fmt, type Region, type Day, type Wind,
} from './plume.ts';

const R: Region = tidy(JSON.parse(readFileSync(new URL('../../public/region.json', import.meta.url), 'utf8')));
const fit = (pts: Array<[number, number]>) => {
  const n = pts.length, sx = pts.reduce((s, p) => s + p[0], 0), sy = pts.reduce((s, p) => s + p[1], 0);
  const sxx = pts.reduce((s, p) => s + p[0] * p[0], 0), sxy = pts.reduce((s, p) => s + p[0] * p[1], 0);
  const a = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  return { a, b: (sy - a * sx) / n };
};
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// --- calibrate tier 1: required U_eff = Q·L / IME on detected synthetic plumes
const r = rng(99);
const cal1: Array<[number, number]> = [];
for (let k = 0; k < 400; k++) {
  const u = 1.8 + r.next() * 8, dir = r.next() * 2 * Math.PI, q = 8000 + r.next() * 40000;
  const w: Wind = { u, ux: Math.sin(dir), uy: Math.cos(dir), curl: r.gauss() * 2 };
  const sx = G1.dx * (7 + r.next() * 6), sy = G1.dy * (7 + r.next() * 6);
  const m = new Float32Array(400); deposit(m, G1, sx, sy, q / 3600, w, Math.min(40000, u * 7200), 250); toPpb(m, G1);
  const resid = new Float32Array(400), z = new Float32Array(400), valid = new Uint8Array(400).fill(1);
  for (let c = 0; c < 400; c++) { resid[c] = m[c] + SIGMA1 * r.gauss(); z[c] = resid[c] / SIGMA1; }
  const day = { z, resid, valid } as unknown as Day;
  const dets = detect(day).filter((d) => d.cells.some((c) => { const [x, y] = cellCenter(G1, c); return Math.hypot(x - sx, y - sy) < 9000; }));
  if (!dets.length) continue;
  const big = dets.sort((a, b) => b.cells.length - a.cells.length)[0];
  const raw = imeRate(resid, big.cells, G1, u, { a: 1, b: 0 }, SIGMA1); // q at U_eff = U
  cal1.push([u, (u * q) / raw.q]);
}
const f1 = fit(cal1);
console.log(`tier-1 U_eff = ${f1.a.toFixed(3)}·U + ${f1.b.toFixed(3)}  (n=${cal1.length})`);
setUeff(1, f1.a, f1.b);

// --- calibrate tier 2 on the imager
const cal2: Array<[number, number]> = [];
const S0 = { region: { ...R, facilities: [] }, chronic: new Float64Array(0), srcs: [], events: [], days: [], detections: [], reported: new Float64Array(0), lakeMask: new Uint8Array(0) };
for (let k = 0; k < 120; k++) {
  const u = 1.8 + r.next() * 8, dir = r.next() * 2 * Math.PI, q = 300 + r.next() * 20000;
  const pos: [number, number] = [-79.8 + r.next() * 0.2, 43.4 + r.next() * 0.2];
  const src = { key: 'x', type: 'fac' as const, ref: 0, x: (pos[0] + 80.4) * 80740, y: (pos[1] - 43) * 111000, pos, prior: 1, label: 'x', kind: 'landfill' as const };
  const day = { wind: { u, ux: Math.sin(dir), uy: Math.cos(dir), curl: r.gauss() }, active: [{ id: 0, src, q, start: 0, end: 0 }] } as unknown as Day;
  setUeff(2, 1, 0);
  const t = tier2(S0 as never, day, pos, k, src);
  if (t.detected && t.errM! < 1500) cal2.push([u, (u * q) / t.q]);
}
const f2 = fit(cal2);
console.log(`tier-2 U_eff = ${f2.a.toFixed(3)}·U + ${f2.b.toFixed(3)}  (n=${cal2.length})`);
setUeff(2, f2.a, f2.b);

// --- the season
const t0 = performance.now();
const S = simulate(R);
console.log(`season simulated in ${fmt(performance.now() - t0)} ms: ${S.events.length} leak events, ${S.detections.length} detections`);
const v = validate(S);
console.log(JSON.stringify({ ...v, recall: v.recall.map((b) => `${b.lo}-${b.hi}: ${b.hit}/${b.n}`) }, null, 1));
console.log('false alarms', S.detections.filter((d) => !d.truth.src).map((d) => `d${d.day} z${d.zMax.toFixed(1)} n${d.cells.length} χ²${fmt(d.dchi2)} share ${d.truth.share.toFixed(2)}`));
console.log('misattributed', S.detections.filter((d) => d.truth.src && !sameSource(d.post[0], d.truth.src)).map((d) => `d${d.day} truth=${d.truth.src!.label}(${d.truth.event ? 'event' : 'chronic'}) top=${d.post[0]?.label} ${d.post[0]?.p.toFixed(2)}`));
const hero = S.detections.filter((d) => d.truth.event?.hero);
console.log('hero detections', hero.map((d) => `day ${d.day} q=${fmt(d.q)}±${fmt(d.qSig)} top=${d.post[0]?.label} p=${d.post[0]?.p.toFixed(2)} base=${d.baseline?.name} ${fmt(d.baseline!.dist)}m dchi2=${fmt(d.dchi2)} ok=${sameSource(d.post[0], d.truth.src)}`));
const last = hero[hero.length - 1];
let ok = true;
const check = (name: string, cond: boolean) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}`); ok &&= cond; };
check('hero detected on the last day', !!last && last.day === 89);
if (last) {
  const day = S.days[last.day];
  const t2 = tier2(S, day, taskPoint(last), 5, last.truth.event!.src);
  console.log('final asset', snap(R, t2.origin));
  console.log(`tier-2: q=${fmt(t2.q)}±${fmt(t2.qSig)} kg/h (true ${last.truth.event!.q}), origin error ${fmt(t2.errM!)} m`);
  const t3 = tier3(S, day, t2.origin, fleet(R), 5, last.truth.event!.src);
  console.log(`tier-3: ${t3.v.id} ${t3.v.unit}, ${fmt(t3.km, 1)} km, ETA ${fmt(t3.etaMin)} min, peak +${t3.peak.toFixed(2)} ppm, range ${fmt(t3.range)} m, pin error ${fmt(t3.errM!)} m`);
  console.log('impact', impact(R, t2.q, t2.origin, 'line'));
  check('hero attributed to the pipeline after tier 2', assetIs(snap(R, t2.origin), last.truth.src));
  console.log('posterior', last.post.slice(0, 4).map((c) => `${c.label} ${c.p.toFixed(2)} ${fmt(c.dist)}m`));
  check('tier-2 origin within 400 m', t2.errM! < 400);
  check('tier-2 rate within 40%', Math.abs(t2.q / last.truth.event!.q - 1) < 0.4);
  check('fleet confirms within 250 m', t3.confirmed && t3.errM! < 250);
}
check('final attribution beats nearest-facility baseline', v.attrFinal > v.attrBase + 0.3);
check('quantification median within 35%', Math.abs(v.qMedianRatio - 1) < 0.35);
check('precision ≥ 70%', v.truePos / Math.max(1, v.detections) >= 0.7);
const sc = scorecard(S).filter((s) => s.gap != null).sort((a, b) => b.gap! - a.gap!);
console.log('scorecard measured:', sc.length, 'top', sc.slice(0, 5).map((s) => `${s.f.name} ${fmt(s.measured!)} vs ${fmt(s.reported)} t`));
console.log(ok ? 'ALL OK' : 'SOME CHECKS FAILED', { UEFF1, UEFF2 });

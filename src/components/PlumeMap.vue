<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { PathLayer, PolygonLayer, ScatterplotLayer, LineLayer, BitmapLayer, ColumnLayer, PointCloudLayer } from '@deck.gl/layers';
import { TripsLayer } from '@deck.gl/geo-layers';
import { SimpleMeshLayer } from '@deck.gl/mesh-layers';
import { LightingEffect, AmbientLight, DirectionalLight } from '@deck.gl/core';
import { facilityModel, truckModel } from '../lib/meshes';
import { season, vehicles, theme } from '../lib/store';
import { G1, G2N, KIND_UI, KX, KY, fmt, cellPoly, cellCenter, toXY, toLL, rng, type Detection, type Tier2, type Tier3, type Facility, type Kind, type LngLat } from '../lib/plume';

// The whole app's map, in 3D: methane columns rising from the 5.6 km satellite grid, a cloud deck floating above
// the cells the satellite couldn't see, wind particles, glowing pipelines, facility pillars; and for an event,
// the 60 m plume as a 3D volume over extruded buildings and the fleet vehicle's readings as a wall of bars.
const props = defineProps<{ day: number; det?: Detection | null; t2?: Tier2 | null; t3?: Tier3 | null; drive?: number; orbit?: boolean; backdrop?: boolean }>();
const emit = defineEmits<{ pick: [id: number] }>();
const el = ref<HTMLDivElement>();
let map: maplibregl.Map | null = null;
let overlay: MapboxOverlay | null = null;
let raf = 0;
let clock = 0;

type RGB = [number, number, number];
type V3 = [number, number, number];
function palette() {
  const css = getComputedStyle(document.documentElement);
  const hex = (v: string): RGB => { const h = css.getPropertyValue(v).trim().replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
  const light = theme.value === 'light';
  return { accent: hex('--accent'), ink: hex('--ink'), pass: hex('--pass'), muted: hex('--muted'), blue: (light ? [37, 99, 235] : [96, 165, 250]) as RGB, amber: (light ? [180, 83, 9] : [251, 191, 36]) as RGB, light };
}
const KIND_GROUP: Record<Kind, 'gas' | 'waste' | 'water' | 'industry'> = {
  compressor: 'gas', pipeline: 'gas', gasplant: 'gas', refinery: 'industry', steel: 'industry', landfill: 'waste', biogas: 'waste', wastewater: 'water',
};
const H1 = 330; // metres of column per ppb above background (vertical exaggeration)
const CLOUD_Z = 16000;

// ---- data, computed once per day / event so the animation loop only moves the clock ----
const land = computed(() => (season.value ? Array.from({ length: G1.nx * G1.ny }, (_, c) => c).filter((c) => !season.value!.lakeMask[c]) : []));
const D = computed(() => season.value?.days[props.day] ?? null);
// a smooth methane landscape: the 20 × 20 grid bilinearly resampled to 80 × 80 fine columns (cloud gaps stay empty)
const UP = 4;
const terrain = computed(() => {
  const d = D.value;
  if (!d) return [];
  const N = G1.nx * UP, out: Array<{ pos: LngLat; v: number }> = [];
  const at = (i: number, j: number) => { i = Math.max(0, Math.min(G1.nx - 1, i)); j = Math.max(0, Math.min(G1.ny - 1, j)); const c = j * G1.nx + i; return d.valid[c] ? Math.max(0, d.resid[c]) : NaN; };
  for (let J = 0; J < N; J++) for (let I = 0; I < N; I++) {
    const gx = (I + 0.5) / UP - 0.5, gy = (J + 0.5) / UP - 0.5, i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
    const own = at(Math.round(gx), Math.round(gy));
    if (Number.isNaN(own)) continue;
    const q = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)].map((v) => (Number.isNaN(v) ? own : v));
    const v = q[0] * (1 - fx) * (1 - fy) + q[1] * fx * (1 - fy) + q[2] * (1 - fx) * fy + q[3] * fx * fy;
    if (v < d.sigma * 0.9) continue;
    out.push({ pos: toLL((I + 0.5) * (G1.dx / UP), (J + 0.5) * (G1.dy / UP)), v: v - d.sigma * 0.9 });
  }
  return out;
});
const floor = computed(() => (D.value ? land.value.filter((c) => D.value!.valid[c]).map((c) => ({ c, r: D.value!.resid[c], poly: cellPoly(G1, c) })) : []));
const clouds = computed(() => (D.value ? land.value.filter((c) => !D.value!.valid[c]).map((c) => ({ c, poly: cellPoly(G1, c).map((p) => [p[0], p[1], CLOUD_Z] as V3) })) : []));
const detCells = computed(() => (season.value ? season.value.detections.filter((d) => d.day === props.day).flatMap((d) => d.cells.map((c) => ({ d, c, poly: cellPoly(G1, c).map((p) => [p[0], p[1], 40] as V3) }))) : []));

// wind particles: streamlines following the day's wind, each with its own phase so the field never pulses
const LOOP = 1000;
const particles = computed(() => {
  const S = season.value, d = D.value;
  if (!S || !d) return [];
  const r = rng(77 + props.day), W = G1.nx * G1.dx, H = G1.ny * G1.dy, out: Array<{ path: V3[]; ts: number[] }> = [];
  for (let k = 0; k < 520; k++) {
    let x = r.next() * W - d.wind.ux * W * 0.3, y = r.next() * H - d.wind.uy * H * 0.3, ux = d.wind.ux, uy = d.wind.uy;
    const z = 600 + r.next() * 2400, phase = r.next() * LOOP, path: V3[] = [], ts: number[] = [];
    const step = 1800 * (d.wind.u / 4.5), turn = (d.wind.curl * step) / 10000;
    for (let i = 0; i < 16; i++) {
      const ll = toLL(x, y); path.push([ll[0], ll[1], z]); ts.push(phase + i * 40);
      x += ux * step; y += uy * step;
      const nux = ux * Math.cos(turn) - uy * Math.sin(turn); uy = ux * Math.sin(turn) + uy * Math.cos(turn); ux = nux;
    }
    out.push({ path, ts });
  }
  return out;
});

// the 60 m plume as a volume: every plume pixel becomes a few points, lofted as the plume spreads vertically
const volume = computed(() => {
  const t2 = props.t2, d = D.value;
  if (!t2 || !d) return [];
  const r = rng(13), out: Array<{ p: V3; v: number }> = [];
  const [ox, oy] = toXY(t2.origin);
  for (let c = 0; c < t2.enh.length; c++) {
    if (!t2.mask[c]) continue;
    const v = t2.enh[c];
    if (v < 40) continue;
    const [x, y] = cellCenter(t2.g, c);
    const along = Math.max(0, (x - ox) * d.wind.ux + (y - oy) * d.wind.uy);
    const top = 60 + 0.06 * along / Math.sqrt(1 + 0.0015 * along) * 9; // σz, exaggerated ×9
    const n = Math.min(7, 2 + Math.floor(v / 70));
    for (let k = 0; k < n; k++) {
      const ll = toLL(x + (r.next() - 0.5) * 60, y + (r.next() - 0.5) * 60);
      out.push({ p: [ll[0], ll[1], top * Math.abs(r.gauss()) * 0.8], v });
    }
  }
  return out;
});
const wall = computed(() => props.t3?.transect.map((t) => ({ pos: t.pos, e: Math.max(0, t.ppm - 2.02) })) ?? []);

let bitmap: HTMLCanvasElement | null = null;
let bitmapFor: Tier2 | null = null;
function scene(t2: Tier2) {
  if (bitmapFor === t2 && bitmap) return bitmap;
  const c = document.createElement('canvas'); c.width = c.height = G2N;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(G2N, G2N);
  const [r, g, b] = palette().accent;
  for (let j = 0; j < G2N; j++) for (let i = 0; i < G2N; i++) {
    const v = t2.enh[j * G2N + i], k = ((G2N - 1 - j) * G2N + i) * 4, inMask = t2.mask[j * G2N + i];
    const a = Math.max(0, Math.min(1, v / 160));
    img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b;
    img.data[k + 3] = inMask ? 40 + a * 150 : Math.max(0, a * 50);
  }
  ctx.putImageData(img, 0, 0);
  bitmap = c; bitmapFor = t2;
  return c;
}

// a low warm sun from the south-west, a cool sky fill, and ambient: the models read as solid objects
const lighting = new LightingEffect({
  ambient: new AmbientLight({ color: [255, 255, 255], intensity: 0.85 }),
  sun: new DirectionalLight({ color: [255, 236, 214], intensity: 1.9, direction: [1.2, 2, -2.2] }),
  sky: new DirectionalLight({ color: [170, 195, 255], intensity: 0.55, direction: [-1.5, -1, -1.4] }),
});
/** A stable pseudo-random 0..1 from a number and a salt. */
const hash01 = (n: number, salt: number) => { const x = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };
const KINDS: Kind[] = ['compressor', 'pipeline', 'gasplant', 'refinery', 'steel', 'landfill', 'wastewater', 'biogas'];
const yawOf = (f: Facility) => Math.floor(hash01(f.id, 41) * 4) * 90 + (hash01(f.id, 43) - 0.5) * 30;
/** A model-space point (metres) to a world position, given the instance's position, yaw and scale. */
function place(pos: LngLat, yawDeg: number, scale: number, p: [number, number, number]): [number, number, number] {
  const a = (yawDeg * Math.PI) / 180, x = (p[0] * Math.cos(a) - p[1] * Math.sin(a)) * scale, y = (p[0] * Math.sin(a) + p[1] * Math.cos(a)) * scale;
  return [pos[0] + x / KX, pos[1] + y / KY, p[2] * scale];
}
const heading = (a: LngLat, b: LngLat) => (Math.atan2((b[1] - a[1]) * KY, (b[0] - a[0]) * KX) * 180) / Math.PI;
const ADD = { blend: true, blendColorOperation: 'add', blendColorSrcFactor: 'src-alpha', blendColorDstFactor: 'one', blendAlphaOperation: 'add', blendAlphaSrcFactor: 'one', blendAlphaDstFactor: 'one', depthWriteEnabled: false } as const;

const lerp = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function zoomScale() { const z = map?.getZoom() ?? 9; return Math.min(24, Math.max(2.4, 2 ** (12.6 - z))); }
function facilityLayers(fs: Facility[], P: ReturnType<typeof palette>, kindColor: (f: Facility) => RGB) {
  const sc = zoomScale(), out: unknown[] = [];
  // a soft pool of the kind colour under each site, so kinds still read from far away
  out.push(new ScatterplotLayer({ id: 'fac-pool', data: fs, getPosition: (f: Facility) => f.pos, getRadius: 120 * sc, getFillColor: (f: Facility) => [...kindColor(f), Math.round((P.light ? 70 : 55) * Math.min(1, (sc - 2) / 4))], parameters: ADD as never, updateTriggers: { getRadius: [sc], getFillColor: [theme.value, sc] } }));
  for (const k of KINDS) {
    const data = fs.filter((f) => f.kind === k);
    if (!data.length) continue;
    const model = facilityModel(k, kindColor(data[0]));
    out.push(new SimpleMeshLayer({
      id: `fac-${k}`, data, mesh: model.mesh as never, getPosition: (f: Facility) => f.pos, getOrientation: (f: Facility) => [0, yawOf(f), 0],
      sizeScale: sc, getColor: [255, 255, 255, 255], pickable: true, autoHighlight: true, highlightColor: [255, 255, 255, 60],
      material: { ambient: 0.32, diffuse: 0.78, shininess: 48, specularColor: [80, 80, 80] },
    }));
    // flare flames: additive, flickering billboards at each flare tip
    if (model.flares.length) {
      const tips = data.flatMap((f) => model.flares.map((t, i) => ({ p: place(f.pos, yawOf(f), sc, t), seed: f.id * 7 + i })));
      out.push(new ScatterplotLayer({
        id: `flare-${k}`, data: tips, getPosition: (d: { p: [number, number, number] }) => d.p, billboard: true, radiusUnits: 'meters',
        getRadius: (d: { seed: number }) => (3.2 + 1.4 * Math.sin(clock / 3 + d.seed) + 0.8 * Math.sin(clock / 1.7 + d.seed * 3)) * sc,
        getFillColor: [255, 190, 90, 240], parameters: ADD as never, updateTriggers: { getRadius: [clock, sc] },
      }), new ScatterplotLayer({
        id: `flare-halo-${k}`, data: tips, getPosition: (d: { p: [number, number, number] }) => d.p, billboard: true, radiusUnits: 'meters', stroked: false,
        getRadius: (d: { seed: number }) => (11 + 2.5 * Math.sin(clock / 4 + d.seed)) * sc, getFillColor: [255, 110, 30, 55], parameters: ADD as never, updateTriggers: { getRadius: [clock, sc] },
      }));
    }
  }
  return out;
}
function layers() {
  const S = season.value;
  if (!S || !D.value) return [];
  const P = palette(), focus = !!props.t2;
  const kindColor = (f: Facility): RGB => ({ gas: P.accent, waste: P.amber, water: P.blue, industry: P.muted }[KIND_GROUP[f.kind]]);
  const hot = P.light ? ([255, 214, 170] as RGB) : ([255, 226, 190] as RGB);
  const out: unknown[] = [
    // ground: a faint heat floor under every retrieved cell
    new PolygonLayer({
      id: 'floor', data: floor.value, getPolygon: (d: { poly: LngLat[] }) => d.poly, stroked: true, lineWidthMinPixels: 0.5, getLineColor: [...P.ink, 18],
      getFillColor: (d: { r: number }) => [...P.accent, d.r > 0 ? Math.min(70, d.r * 2.5) * (focus ? 0.3 : 1) : 6],
      updateTriggers: { getFillColor: [theme.value, focus] },
    }),
    // methane landscape: height and colour by ppb above background
    new ColumnLayer({
      id: 'terrain', pickable: true, autoHighlight: true, highlightColor: [255, 255, 255, 120], data: terrain.value, getPosition: (d: { pos: LngLat }) => d.pos, diskResolution: 4, angle: 45, radius: 560, coverage: 0.92, extruded: true,
      getElevation: (d: { v: number }) => d.v * H1, opacity: 0.9, visible: !focus, // the close-up belongs to the 60 m scene
      getFillColor: (d: { v: number }) => [...lerp(lerp(P.light ? [255, 200, 170] as RGB : [90, 40, 25] as RGB, P.accent, Math.min(1, d.v / 12)), hot, Math.min(1, Math.max(0, (d.v - 14) / 22))), 255],
      material: { ambient: 0.5, diffuse: 0.65, shininess: 60, specularColor: [255, 210, 170] },
      updateTriggers: { getFillColor: [theme.value] },
    }),
    // cloud deck: cells with no retrieval, floating overhead
    new PolygonLayer({ id: 'clouds', data: clouds.value, getPolygon: (d: { poly: V3[] }) => d.poly, filled: true, stroked: false, getFillColor: P.light ? [255, 255, 255, 150] : [200, 205, 215, 34], visible: !focus && !props.backdrop }),
    // pipelines: a soft glow under a bright core
    new PathLayer({ id: 'pipes-glow', pickable: true, data: S.region.pipelines, getPath: (p: { path: LngLat[] }) => p.path, getColor: [...P.accent, P.light ? 40 : 55], widthMinPixels: 6, capRounded: true, jointRounded: true }),
    new PathLayer({ id: 'pipes', data: S.region.pipelines, getPath: (p: { path: LngLat[] }) => p.path, getColor: P.light ? [...P.ink, 150] : [255, 236, 220, 170], widthMinPixels: 1.2 }),
    // facilities: real 3D models per kind, scaled up when zoomed out so they stay readable, true size close in
    ...facilityLayers(S.region.facilities, P, kindColor),
    // wind
    new TripsLayer({
      id: 'wind', data: particles.value, getPath: (d: { path: V3[] }) => d.path, getTimestamps: (d: { ts: number[] }) => d.ts,
      getColor: P.light ? [40, 40, 50] : [235, 240, 255], opacity: focus ? 0.12 : 0.42, widthMinPixels: 1.4, trailLength: 180, currentTime: clock % LOOP + 600, fadeTrail: true,
    }),
    // detected plumes: a hot outline at the top of each column
    new PolygonLayer({
      id: 'dets', data: detCells.value, getPolygon: (x: { poly: V3[] }) => x.poly, filled: false, stroked: true,
      getLineColor: [...hot, 255], lineWidthMinPixels: 2.2, pickable: true,
      onClick: (info: { object?: { d: Detection } }) => info.object && emit('pick', info.object.d.id),
    }),
  ];
  const det = props.det;
  if (det && !props.t2) {
    const pulse = 0.5 + 0.5 * Math.sin(clock / 9);
    out.push(
      new LineLayer({ id: 'post', data: det.post.slice(0, 6), getSourcePosition: () => [...det.centroid, 2500], getTargetPosition: (c: { pos: LngLat }) => [...c.pos, 0], getColor: (c: { p: number }) => [...P.ink, 60 + 195 * c.p], getWidth: (c: { p: number }) => 1 + 7 * c.p, widthUnits: 'pixels' }),
      new ScatterplotLayer({ id: 'cands', data: det.post.slice(0, 6), getPosition: (c: { pos: LngLat }) => c.pos, getRadius: (c: { p: number }) => 500 + 700 * c.p * pulse, radiusMinPixels: 5, filled: false, stroked: true, getLineColor: [...P.ink, 220], lineWidthMinPixels: 1.5, updateTriggers: { getRadius: [Math.round(pulse * 20)] } }),
    );
  }
  if (props.t2) {
    const t2 = props.t2, [sw, ne] = t2.bounds;
    out.push(
      new BitmapLayer({ id: 't2', image: scene(t2), bounds: [sw[0], sw[1], ne[0], ne[1]], updateTriggers: { image: [theme.value] } }),
      new PointCloudLayer({
        id: 'volume', data: volume.value, getPosition: (d: { p: V3 }) => d.p, pointSize: 2.6, sizeUnits: 'pixels',
        getColor: (d: { v: number }) => [...lerp(P.accent, hot, Math.min(1, d.v / 400)), Math.min(230, 60 + d.v * 0.6)],
        material: false as never, updateTriggers: { getColor: [theme.value] },
      }),
      new ColumnLayer({ id: 'origin', data: [t2.origin], getPosition: (p: LngLat) => p, radius: 18, diskResolution: 16, getElevation: 900, getFillColor: [...hot, 255], extruded: true }),
      new ScatterplotLayer({ id: 'origin-ring', data: [t2.origin], getPosition: (p: LngLat) => p, getRadius: 80 + 60 * (0.5 + 0.5 * Math.sin(clock / 8)), filled: false, stroked: true, getLineColor: [...hot, 255], lineWidthMinPixels: 2, updateTriggers: { getRadius: [Math.round(clock / 2)] } }),
    );
  }
  if (props.t3) {
    const t3 = props.t3, k = props.drive ?? 1;
    const start = t3.v.pos, mid = t3.line[0], n = t3.transect.length;
    const shown = k < 0.7 ? 0 : Math.max(1, Math.floor(((k - 0.7) / 0.3) * n));
    const pos: LngLat = k < 0.7 ? [start[0] + (mid[0] - start[0]) * (k / 0.7), start[1] + (mid[1] - start[1]) * (k / 0.7)] : t3.transect[Math.min(n - 1, shown - 1)].pos;
    out.push(
      new PathLayer({ id: 'route', data: [[start, mid]], getPath: (p: LngLat[]) => p, getColor: [...P.pass, 170], widthMinPixels: 2.5 }),
      new PathLayer({ id: 'road', data: [t3.line], getPath: (p: LngLat[]) => p, getColor: [...P.ink, 60], widthMinPixels: 3 }),
      new ColumnLayer({
        id: 'wall', data: wall.value.slice(0, shown), getPosition: (d: { pos: LngLat }) => d.pos, radius: 16, diskResolution: 8, extruded: true,
        getElevation: (d: { e: number }) => 20 + 110 * Math.sqrt(d.e), getFillColor: (d: { e: number }) => (d.e > 0.5 ? [...lerp(P.accent, hot, Math.min(1, d.e / 120)), 255] : [...P.pass, 230]),
        material: { ambient: 0.7, diffuse: 0.5 }, updateTriggers: { getFillColor: [theme.value] },
      }),
      new SimpleMeshLayer({
        id: 'vehicle', data: [pos], mesh: truckModel() as never, getPosition: (p: LngLat) => p, sizeScale: Math.max(1, zoomScale() * 3.2),
        getOrientation: () => [0, k < 0.7 ? heading(start, mid) : heading(t3.line[0], t3.line[1]), 0], getColor: [255, 255, 255, 255],
        material: { ambient: 0.45, diffuse: 0.7, shininess: 90, specularColor: [120, 120, 120] },
      }),
      new ScatterplotLayer({ id: 'vehicle-ring', data: [pos], getPosition: (p: LngLat) => p, getRadius: 70 + 50 * (0.5 + 0.5 * Math.sin(clock / 6)), filled: false, stroked: true, getLineColor: [...P.pass, 255], lineWidthMinPixels: 2, updateTriggers: { getRadius: [Math.round(clock / 2)] } }),
      ...(k >= 1 ? [new ColumnLayer({ id: 'pin', data: [t3.pin], getPosition: (p: LngLat) => p, radius: 14, diskResolution: 16, getElevation: 1400, getFillColor: [...P.pass, 255], extruded: true })] : []),
    );
  } else if (props.t2) {
    out.push(new SimpleMeshLayer({
      id: 'fleet', data: vehicles.value.filter((v) => v.sensor), mesh: truckModel() as never, getPosition: (v: { pos: LngLat }) => v.pos, sizeScale: Math.max(1, zoomScale() * 3.2),
      getOrientation: (v: { id: string }) => [0, hash01(v.id.length * 31 + v.id.charCodeAt(2), 5) * 360, 0], getColor: [255, 255, 255, 255],
    }));
  }
  return out;
}

const styleUrl = () => `https://tiles.openfreemap.org/styles/${theme.value === 'light' ? 'positron' : 'dark'}`;
function decorate() {
  if (!map) return;
  const light = theme.value === 'light';
  // 3D buildings for the close-up, and a sky that fades into haze at the horizon
  if (!map.getLayer('b3d') && map.getSource('openmaptiles')) map.addLayer({
    id: 'b3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 11.5,
    paint: { 'fill-extrusion-color': light ? '#d9d9de' : '#2b2b30', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.9 },
  });
  try {
    (map as unknown as { setSky: (s: object) => void }).setSky(light
      ? { 'sky-color': '#eef1f6', 'horizon-color': '#ffffff', 'fog-color': '#ffffff', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.2 }
      : { 'sky-color': '#0b0b10', 'horizon-color': '#3a2418', 'fog-color': '#121216', 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.15 });
  } catch { /* older styles without sky support */ }
}
function tooltip(info: { object?: unknown; layer?: { id: string } | null }) {
  const o = info.object as Record<string, unknown> | undefined, id = info.layer?.id;
  if (!o || !id || props.backdrop) return null;
  const html = id.startsWith('fac-') && id !== 'fac-pool' ? `<b>${(o as unknown as Facility).name}</b><span>${KIND_UI[(o as unknown as Facility).kind].label}${(o as unknown as Facility).operator ? ` · ${(o as unknown as Facility).operator}` : ''}</span>`
    : id === 'terrain' ? `<b>+${fmt((o.v as number) + (D.value?.sigma ?? 0) * 0.9, 0)} ppb</b><span>XCH₄ above background</span>`
    : id === 'pipes-glow' ? `<b>${(o.op as string) || 'Unlabelled'} ${o.sub as string} pipeline</b><span>OpenStreetMap</span>`
    : id === 'dets' ? `<b>Plume detected</b><span>click to open the alert</span>` : null;
  return html ? { html, className: 'map-tip' } : null;
}
function frame() {
  clock += 1;
  // slow cinematic orbit when nobody is touching the map
  if (props.orbit && map && !map.isMoving()) map.setBearing(map.getBearing() + (props.backdrop ? 0.05 : 0.03));
  overlay?.setProps({ layers: layers() as never });
  raf = requestAnimationFrame(frame);
}
onMounted(() => {
  maplibregl.setWorkerUrl(new URL('./maplibre-gl-worker.mjs', location.href).href);
  map = new maplibregl.Map({
    container: el.value!, style: styleUrl(), center: props.backdrop ? [-79.62, 43.47] : [-79.72, 43.5], zoom: props.backdrop ? 8.9 : 8.55, pitch: props.backdrop ? 66 : 58, bearing: -22, maxPitch: 75,
    attributionControl: { compact: true }, interactive: !props.backdrop,
  });
  if (!props.backdrop) map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.on('style.load', decorate);
  if (!props.backdrop) map.setPadding({ left: el.value!.clientWidth > 900 ? 300 : 0, top: 60, right: 0, bottom: 80 }); // keep the scene clear of the glass panels
  overlay = new MapboxOverlay({ interleaved: false, layers: [], effects: [lighting], getTooltip: tooltip as never });
  map.addControl(overlay as unknown as maplibregl.IControl);
  raf = requestAnimationFrame(frame);
  if (props.det) fly();
});
onBeforeUnmount(() => { cancelAnimationFrame(raf); map?.remove(); });
watch(theme, () => { bitmapFor = null; map?.setStyle(styleUrl()); });
function fly() {
  if (!map) return;
  if (props.t3 && (props.drive ?? 0) < 0.05) map.flyTo({ center: props.t3.line[0], zoom: 13.2, pitch: 64, bearing: map.getBearing() + 25, duration: 2200 });
  else if (props.t2 && D.value) {
    // look across the wind so the plume streams left to right, centred a little downwind of the source
    const w = D.value.wind, [ox, oy] = toXY(props.t2.origin);
    map.flyTo({ center: toLL(ox + w.ux * 1800, oy + w.uy * 1800), zoom: 12.6, pitch: 64, bearing: (Math.atan2(w.ux, w.uy) * 180) / Math.PI - 90, duration: 2600 });
  }
  else if (props.det) map.flyTo({ center: props.det.centroid, zoom: 9.4, pitch: 58, bearing: -20, duration: 1800 });
}
watch(() => [props.det?.id, !!props.t2, !!props.t3], fly);
defineExpose({ fly });
</script>

<template>
  <div class="twin-map" ref="el" role="img" aria-label="3D map of the Golden Horseshoe: methane columns, clouds, wind, pipelines and facilities" />
</template>

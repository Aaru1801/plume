// Procedural 3D models, built from primitives in code (no downloaded assets): one per facility kind, plus the
// fleet pickup. Units are metres; x = east, y = north, z = up; the origin sits on the ground at the site centre.
// Each model also lists its flare tips so the map can light them.
import type { Kind } from './plume';

type C3 = [number, number, number];
type V3 = [number, number, number];
export type Mesh = { attributes: { positions: { size: 3; value: Float32Array }; normals: { size: 3; value: Float32Array }; colors: { size: 3; value: Float32Array } } };
export type Model = { mesh: Mesh; flares: V3[]; beacon: V3 };

// a palette of real-world materials
const CONCRETE: C3 = [0.64, 0.64, 0.66], PAD: C3 = [0.3, 0.3, 0.32], WHITE: C3 = [0.9, 0.91, 0.92], STEEL: C3 = [0.42, 0.45, 0.5];
const DARK: C3 = [0.2, 0.21, 0.24], RUST: C3 = [0.5, 0.3, 0.2], GASPIPE: C3 = [0.92, 0.74, 0.18], ROOF: C3 = [0.5, 0.52, 0.55];
const WATER: C3 = [0.22, 0.4, 0.5], GRASS: C3 = [0.38, 0.46, 0.3], SOIL: C3 = [0.46, 0.42, 0.33], GLASS: C3 = [0.25, 0.32, 0.4];

class Builder {
  p: number[] = []; n: number[] = []; c: number[] = [];
  tri(a: V3, b: V3, d: V3, col: C3, na?: V3, nb?: V3, nd?: V3) {
    if (!na) { // flat normal
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      const x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0], l = Math.hypot(x, y, z) || 1;
      na = nb = nd = [x / l, y / l, z / l];
    }
    this.p.push(...a, ...b, ...d); this.n.push(...na, ...nb!, ...nd!); this.c.push(...col, ...col, ...col);
  }
  quad(a: V3, b: V3, d: V3, e: V3, col: C3) { this.tri(a, b, d, col); this.tri(a, d, e, col); }
  /** Axis-aligned box from its centre-bottom; `top` can differ in colour (roofs). */
  box(x: number, y: number, z: number, w: number, d: number, h: number, col: C3, top: C3 = col) {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - d / 2, y1 = y + d / 2, z0 = z, z1 = z + h;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], top);
    this.quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], col);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], col);
    this.quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], col);
    this.quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], col);
  }
  /** Cylinder between two points (any direction), smooth sides, flat caps. */
  cyl(a: V3, b: V3, r: number, col: C3, seg = 20, cap: C3 = col) {
    const ax = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(ax[0], ax[1], ax[2]);
    const k = ax.map((v) => v / L) as V3;
    const t: V3 = Math.abs(k[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u = norm(cross(k, t)), v = cross(k, u);
    const ring = (o: V3, i: number): [V3, V3] => {
      const th = (i / seg) * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th);
      const nrm: V3 = [u[0] * cs + v[0] * sn, u[1] * cs + v[1] * sn, u[2] * cs + v[2] * sn];
      return [[o[0] + nrm[0] * r, o[1] + nrm[1] * r, o[2] + nrm[2] * r], nrm];
    };
    for (let i = 0; i < seg; i++) {
      const [p0, n0] = ring(a, i), [p1, n1] = ring(a, i + 1), [q0] = ring(b, i), [q1] = ring(b, i + 1);
      this.tri(p0, p1, q1, col, n0, n1, n1); this.tri(p0, q1, q0, col, n0, n1, n0);
      this.tri(b, q0, q1, cap, k, k, k);
      const nk: V3 = [-k[0], -k[1], -k[2]];
      this.tri(a, p1, p0, col, nk, nk, nk);
    }
  }
  vcyl(x: number, y: number, z: number, r: number, h: number, col: C3, cap: C3 = col, seg = 20) { this.cyl([x, y, z], [x, y, z + h], r, col, seg, cap); }
  /** Half-ellipsoid (domes, landfill mounds, digester caps). */
  dome(x: number, y: number, z: number, rx: number, ry: number, rz: number, col: C3, seg = 28, rings = 10) {
    const P = (i: number, j: number): [V3, V3] => {
      const th = (i / seg) * Math.PI * 2, ph = (j / rings) * (Math.PI / 2);
      const cx = Math.cos(th) * Math.cos(ph), cy = Math.sin(th) * Math.cos(ph), cz = Math.sin(ph);
      return [[x + rx * cx, y + ry * cy, z + rz * cz], norm([cx / rx, cy / ry, cz / rz])];
    };
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
      const [a, na] = P(i, j), [b, nb] = P(i + 1, j), [d, nd] = P(i + 1, j + 1), [e, ne] = P(i, j + 1);
      this.tri(a, b, d, col, na, nb, nd); this.tri(a, d, e, col, na, nd, ne);
    }
  }
  /** A tank with a dome roof. */
  tank(x: number, y: number, r: number, h: number, col: C3 = WHITE) { this.vcyl(x, y, 0, r, h, col); this.dome(x, y, h, r, r, r * 0.22, col, 24, 5); }
  /** A stack with a coloured band near the top. */
  stack(x: number, y: number, z: number, r: number, h: number, col: C3, band: C3) {
    this.vcyl(x, y, z, r, h * 0.86, col); this.vcyl(x, y, z + h * 0.86, r * 1.02, h * 0.1, band); this.vcyl(x, y, z + h * 0.96, r * 0.96, h * 0.04, DARK);
  }
  pipeRun(a: V3, b: V3, r: number, col: C3 = GASPIPE) { this.cyl(a, b, r, col, 10); }
  build(): Mesh {
    return { attributes: { positions: { size: 3, value: new Float32Array(this.p) }, normals: { size: 3, value: new Float32Array(this.n) }, colors: { size: 3, value: new Float32Array(this.c) } } };
  }
}
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function compressor(acc: C3): Model {
  const B = new Builder();
  B.box(0, 0, 0, 150, 100, 0.6, PAD);
  B.box(-15, 10, 0.6, 64, 30, 15, CONCRETE, ROOF);           // compressor hall
  B.box(-15, -6, 0.6, 64, 2, 15.2, acc);                      // painted fascia
  for (let i = 0; i < 3; i++) B.stack(-38 + i * 22, 20, 15.6, 2.2, 22, STEEL, acc); // turbine exhausts
  for (let i = 0; i < 2; i++) { B.tank(35 + i * 14, 20, 4, 11, WHITE); }       // scrubbers
  for (let k = 0; k < 3; k++) B.pipeRun([-70, -25 + k * 4, 4], [70, -25 + k * 4, 4], 1.1); // header pipes
  for (let i = 0; i < 6; i++) B.box(-60 + i * 24, -21, 0.6, 1.2, 14, 3.4, STEEL);       // pipe-rack bents
  B.box(40, -32, 0.6, 18, 10, 5, WHITE, ROOF);                // control building
  B.stack(62, 30, 0.6, 1.2, 34, STEEL, [0.9, 0.3, 0.2]);      // blowdown vent
  return { mesh: B.build(), flares: [], beacon: [-15, 10, 40] };
}
function station(acc: C3): Model {
  const B = new Builder();
  B.box(0, 0, 0, 60, 44, 0.5, PAD);
  B.box(-16, 10, 0.5, 12, 8, 4.5, WHITE, acc);                 // meter shed
  for (let i = 0; i < 4; i++) { B.vcyl(-4 + i * 7, -6, 0.5, 0.9, 3.5, GASPIPE); B.pipeRun([-4 + i * 7, -6, 4], [-4 + i * 7, 8, 4], 0.9); }
  B.pipeRun([-28, -6, 1.6], [28, -6, 1.6], 1.4); B.pipeRun([-28, 8, 4], [28, 8, 4], 1.4);
  B.stack(20, 14, 0.5, 0.7, 12, STEEL, acc);                  // vent
  return { mesh: B.build(), flares: [], beacon: [-16, 10, 16] };
}
function gasplant(acc: C3): Model {
  const B = new Builder();
  B.box(0, 0, 0, 170, 110, 0.6, PAD);
  B.box(-20, 0, 0.6, 80, 40, 24, CONCRETE, ROOF);             // turbine hall
  B.box(-20, -20.5, 0.6, 80, 1.2, 24.4, GLASS);                // glazing strip
  B.box(38, 0, 0.6, 30, 16, 30, STEEL, DARK);                  // heat-recovery boiler
  B.stack(60, 0, 0.6, 4.5, 75, WHITE, acc);                    // chimney
  B.tank(-55, 38, 9, 12); B.tank(-32, 38, 9, 12);
  for (let i = 0; i < 4; i++) B.box(-60 + i * 16, -42, 0.6, 13, 13, 8, STEEL, DARK); // air coolers
  return { mesh: B.build(), flares: [], beacon: [60, 0, 82] };
}
function refinery(acc: C3): Model {
  const B = new Builder();
  B.box(0, 0, 0, 240, 170, 0.6, PAD);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) B.tank(-80 + i * 34, 40 + j * 34, 13, 15);
  B.stack(30, 10, 0.6, 3.4, 52, STEEL, acc); B.stack(44, 10, 0.6, 2.6, 40, STEEL, acc); B.stack(30, -8, 0.6, 2.4, 34, STEEL, acc);
  B.box(55, -40, 0.6, 50, 22, 14, CONCRETE, ROOF);
  for (let k = 0; k < 4; k++) B.pipeRun([-100, -10 + k * 3, 6], [100, -10 + k * 3, 6], 0.9, k % 2 ? STEEL : GASPIPE);
  B.stack(100, 70, 0.6, 1.4, 70, STEEL, [0.9, 0.3, 0.2]);      // flare stack
  return { mesh: B.build(), flares: [[100, 70, 71]], beacon: [30, 10, 60] };
}
function steel(acc: C3): Model {
  const B = new Builder();
  B.box(0, 0, 0, 300, 180, 0.6, PAD);
  B.box(-40, -40, 0.6, 210, 50, 26, DARK, [0.3, 0.3, 0.33]);   // mill building
  B.vcyl(70, 45, 0.6, 11, 40, RUST); B.cyl([70, 45, 40.6], [70, 45, 52], 6, RUST);  // blast furnace
  for (let i = 0; i < 3; i++) B.vcyl(40 + i * 16, 60, 0.6, 6, 34, RUST, DARK);       // stoves
  for (let i = 0; i < 4; i++) B.stack(-90 + i * 30, 40, 0.6, 3, 85, CONCRETE, acc);
  B.pipeRun([70, 45, 48], [20, 45, 48], 2.2, RUST);
  return { mesh: B.build(), flares: [[-90, 40, 86]], beacon: [70, 45, 60] };
}
function landfill(acc: C3): Model {
  const B = new Builder();
  B.dome(0, 0, 0, 240, 170, 32, GRASS, 36, 12);                // capped mound
  B.dome(-60, 40, 30.5, 70, 50, 4, SOIL, 24, 4);               // active cell
  B.box(150, -110, 0, 60, 34, 0.8, WATER);                     // leachate pond
  B.box(170, -50, 0, 18, 10, 5, WHITE, acc);                   // gas plant
  B.stack(185, -46, 0, 1.3, 16, STEEL, [0.9, 0.3, 0.2]);       // enclosed flare
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, r = 0.55; B.vcyl(Math.cos(a) * 240 * r, Math.sin(a) * 170 * r, 24, 0.7, 2.4, WHITE); } // gas wellheads
  return { mesh: B.build(), flares: [[185, -46, 17]], beacon: [170, -50, 22] };
}
function wastewater(acc: C3): Model {
  const B = new Builder();
  B.box(0, 0, 0, 200, 140, 0.5, PAD);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const x = -60 + i * 44, y = 25 + j * 44; B.vcyl(x, y, 0.5, 18, 3.2, CONCRETE, WATER, 32); B.box(x, y, 3.7, 36, 1.2, 0.8, STEEL); }
  for (let k = 0; k < 3; k++) B.box(40, 40 - k * 22, 0.5, 70, 18, 3.5, CONCRETE, WATER);   // aeration basins
  B.box(-40, -45, 0.5, 40, 22, 9, WHITE, acc);                 // operations building
  B.tank(50, -45, 10, 14, [0.4, 0.55, 0.45]);                  // digester
  return { mesh: B.build(), flares: [], beacon: [-40, -45, 18] };
}
function biogas(acc: C3): Model {
  const B = new Builder();
  B.box(0, 0, 0, 110, 80, 0.5, PAD);
  for (let i = 0; i < 2; i++) { B.vcyl(-22 + i * 30, 10, 0.5, 11, 10, CONCRETE); B.dome(-22 + i * 30, 10, 10.5, 11, 11, 9, [0.38, 0.5, 0.36]); }
  B.dome(35, -18, 0.5, 13, 13, 13, WHITE);                     // gas holder
  B.box(-20, -25, 0.5, 22, 12, 7, WHITE, acc);
  B.stack(40, 22, 0.5, 0.9, 12, STEEL, [0.9, 0.3, 0.2]);
  return { mesh: B.build(), flares: [[40, 22, 13]], beacon: [-20, -25, 14] };
}

const BUILD: Record<Kind, (acc: C3) => Model> = { compressor, pipeline: station, gasplant, refinery, steel, landfill, wastewater, biogas };
const cache = new Map<string, Model>();
export function facilityModel(kind: Kind, accent: [number, number, number]): Model {
  const key = `${kind}:${accent.join(',')}`;
  if (!cache.has(key)) cache.set(key, BUILD[kind](accent.map((v) => v / 255) as C3));
  return cache.get(key)!;
}

/** The fleet pickup: body, cab, glass, wheels, a light bar and the methane-sensor mast. Faces +x. */
let truck: Mesh | null = null;
export function truckModel(): Mesh {
  if (truck) return truck;
  const B = new Builder(), BODY: C3 = [0.95, 0.96, 0.97], BAR: C3 = [0.2, 0.85, 0.45];
  B.box(0, 0, 0.55, 5.6, 2.05, 0.95, BODY);                    // chassis + bed
  B.box(0.75, 0, 1.5, 2.5, 1.95, 0.95, BODY, BODY);            // cab
  B.box(2.02, 0, 1.6, 0.06, 1.8, 0.72, GLASS);                 // windscreen
  B.box(0.75, 1.0, 1.62, 2.1, 0.04, 0.6, GLASS); B.box(0.75, -1.0, 1.62, 2.1, 0.04, 0.6, GLASS);
  B.box(-1.6, 0, 1.5, 2.2, 1.9, 0.12, [0.25, 0.27, 0.3]);      // bed liner
  B.box(0.75, 0, 2.45, 0.35, 1.5, 0.14, BAR);                  // light bar
  B.vcyl(-2.2, 0.6, 1.5, 0.06, 1.6, STEEL, STEEL, 8); B.vcyl(-2.2, 0.6, 3.1, 0.16, 0.3, BAR, BAR, 10); // sensor mast + inlet
  for (const [x, y] of [[1.8, 1.05], [1.8, -1.05], [-1.8, 1.05], [-1.8, -1.05]] as const) B.cyl([x, y - 0.16, 0.42], [x, y + 0.16, 0.42], 0.42, [0.1, 0.1, 0.11], 16, [0.55, 0.57, 0.6]);
  truck = B.build();
  return truck;
}

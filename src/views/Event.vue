<script setup lang="ts">
import { computed, ref, shallowRef, watch, onBeforeUnmount, onMounted, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import RailShell from '../components/RailShell.vue';
import PlumeMap from '../components/PlumeMap.vue';
import Icon from '../components/Icon.vue';
import StoryBar from '../components/StoryBar.vue';
import { season, vehicles, day, latest, loadSeason, demo, say, beat, stopDemo } from '../lib/store';
import { tier2, tier3, snap, impact, taskPoint, townOf, fmt, fmtDate, fmtQ, compass, KIND_UI, GWP20, type Tier2, type Tier3, type Kind } from '../lib/plume';

// One alert, three tiers: screen (satellite) → pin (high-res imager) → confirm (Geotab fleet) → act.
const route = useRoute();
const router = useRouter();
const S = computed(() => season.value!);
const det = computed(() => {
  const id = route.params.id;
  return (id !== undefined && id !== '' ? S.value.detections[Number(id)] : null) ?? latest.value!;
});
const D = computed(() => S.value.days[det.value.day]);
const t2 = shallowRef<Tier2 | null>(null);
const t3 = shallowRef<Tier3 | null>(null);
const busy = ref<'' | 'image' | 'drive'>('');
const drive = ref(0);
let raf = 0, tm = 0;
// the season may still be loading when this page opens from a link: only touch det once it exists
watch(() => (season.value ? det.value : null), (d) => {
  t2.value = null; t3.value = null; busy.value = ''; drive.value = 0; cancelAnimationFrame(raf); clearTimeout(tm);
  if (d) day.value = d.day;
}, { immediate: true });
onBeforeUnmount(() => { cancelAnimationFrame(raf); clearTimeout(tm); stopDemo(); });

// the rest of the demo: attribution → 60 m pass → truck → action, narrated, with the deck following along
const deck = ref<HTMLElement>();
async function follow() { await nextTick(); const steps = deck.value?.querySelectorAll('.step, .raw.truth'); steps?.[steps.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
async function runStory() {
  demo.value = true;
  const d = det.value;
  say(`Who's leaking? Plume runs a plume model from every facility and every 1.5 km of pipeline under today's wind. Unit8's rule would just blame the nearest site: ${d.baseline?.name}.`, 3);
  if (!(await beat(5200))) return;
  say('At 5.6 km the satellite can only narrow the search, so Plume tasks a 60 m pass over the most likely area.', 4);
  task();
  if (!(await beat(4200))) return;
  await follow();
  const a = asset.value;
  say(a && t2.value?.detected ? `The 60 m scene finds the plume's origin ${fmt(a.dist)} m from a ${a.kind === 'line' ? 'gas pipeline' : a.label}, leaking ${fmtQ(t2.value.q)}. The nearest-facility guess was the wrong site.` : 'No plume in the 60 m scene: the release has likely stopped.', 5);
  if (!(await beat(5200)) || !t2.value?.detected) return;
  dispatch();
  say(`Plume sends the nearest Geotab vehicle with a methane sensor, ${t3.value!.v.id}, ${fmt(t3.value!.km, 1)} km away, to drive a road across the plume.`, 6);
  if (!(await beat(5400))) return;
  await follow();
  say(`Confirmed from the road: +${fmt(t3.value!.peak, 0)} ppm. That's ${fmt(imp.value.tCO2eDay)} t CO₂e a day. Notices for the operator and the community are drafted and ready to send.`, 7);
  await follow();
  if (!(await beat(7000))) return;
  stopDemo();
}
onMounted(async () => { if (route.query.auto) { await loadSeason(); await nextTick(); runStory(); } });

const label = (k: Kind | 'line' | 'unknown') => (k === 'line' ? 'Pipeline' : k === 'unknown' ? 'Not in OpenStreetMap' : KIND_UI[k].label);
const truthSrc = computed(() => det.value.truth.src);
function task() {
  busy.value = 'image';
  tm = window.setTimeout(() => { t2.value = tier2(S.value, D.value, taskPoint(det.value), 5 + det.value.id, truthSrc.value); busy.value = ''; }, 900);
}
function dispatch() {
  if (!t2.value) return;
  t3.value = tier3(S.value, D.value, t2.value.origin, vehicles.value, 9 + det.value.id, truthSrc.value);
  busy.value = 'drive'; drive.value = 0;
  const t0 = performance.now();
  const step = (t: number) => { drive.value = Math.min(1, (t - t0) / 4200); if (drive.value < 1) raf = requestAnimationFrame(step); else busy.value = ''; };
  raf = requestAnimationFrame(step);
}
const asset = computed(() => (t2.value?.detected ? snap(S.value.region, t2.value.origin) : null));
const q = computed(() => (t2.value?.detected ? t2.value.q : det.value.q));
const where = computed(() => t3.value && drive.value >= 1 ? t3.value.pin : t2.value?.origin ?? taskPoint(det.value));
const imp = computed(() => impact(S.value.region, q.value, where.value, asset.value?.kind === 'unknown' ? 'line' : asset.value?.kind ?? det.value.post[0]?.kind ?? 'line'));
const town = computed(() => townOf(S.value.region, where.value));
const baseRight = computed(() => asset.value && asset.value.type === 'fac' && det.value.baseline?.id === asset.value.ref);
const stage = computed(() => (t3.value && drive.value >= 1 ? 4 : t3.value ? 3 : t2.value ? 2 : 1));

// transect chart
const TW = 360, TH = 120;
const tMax = computed(() => Math.max(3, ...(t3.value?.transect.map((t) => t.ppm) ?? [3])));
const tPath = computed(() => {
  const T = t3.value?.transect ?? [];
  const n = Math.max(1, Math.floor(drive.value >= 0.7 ? ((drive.value - 0.7) / 0.3) * T.length : 0));
  return T.slice(0, n).map((t, i) => `${i ? 'L' : 'M'}${((t.s + 1600) / 3200) * TW},${TH - 14 - ((t.ppm - 1.9) / (tMax.value - 1.9)) * (TH - 24)}`).join(' ');
});

// drafted messages (the analyst sends them; nothing leaves the app)
const lat = (p: [number, number]) => `${p[1].toFixed(5)}, ${p[0].toFixed(5)}`;
const notice = computed(() => `Methane release detected near ${town.value}, ${fmtDate(det.value.day)} 2026.
Estimated rate ${fmtQ(q.value)} (±${fmt(((t2.value?.qSig ?? det.value.qSig) / q.value) * 100)}%), ${fmt(imp.value.tCO2eDay)} t CO₂e a day (20-year GWP ${GWP20}).
Source: ${asset.value?.label ?? det.value.post[0]?.label} at ${lat(where.value)}${t3.value && drive.value >= 1 ? `, confirmed on the ground by vehicle ${t3.value.v.id} (+${fmt(t3.value.peak, 1)} ppm)` : ''}.
Please confirm isolation and repair, and report under Ontario Reg. 390/18 and the federal methane regulations.`);
const hen = computed(() => `Air quality note for ${town.value}: a natural-gas release was found nearby on ${fmtDate(det.value.day)}. ${imp.value.pop > 2000 ? `About ${fmt(Math.round(imp.value.pop / 1000) * 1000)} people live within 3 km. ` : ''}Methane isn't toxic at these levels, but the operator has been notified and asked to repair it. If you smell gas, call 911 and Enbridge's emergency line from outside.`);
const copied = ref('');
async function copy(k: string, text: string) { try { await navigator.clipboard.writeText(text); copied.value = k; setTimeout(() => (copied.value = ''), 1600); } catch { copied.value = ''; } }
const logs = computed(() => {
  const T = t3.value;
  if (!T) return [];
  return T.transect.filter((_, i) => i % 20 === 0).map((t, i) => ({
    device: { id: T.v.id }, dateTime: new Date(Date.UTC(2026, 8, 6 + det.value.day, 19, 10 + Math.round(T.etaMin)) + i * 15000).toISOString(),
    latitude: +t.pos[1].toFixed(5), longitude: +t.pos[0].toFixed(5), diagnostic: { id: 'aMethanePpm (IOX expansion)' }, data: +t.ppm.toFixed(2),
  }));
});
</script>

<template>
  <RailShell>
    <div class="twin event">
      <div class="twin-stage">
        <PlumeMap :day="det.day" :det="det" :t2="t2" :t3="t3" :drive="drive" />
        <StoryBar />
        <div class="glass twin-kpi">
          <p class="eyebrow"><span class="sim-tag">Simulated</span> Alert #{{ det.id + 1 }} · {{ fmtDate(det.day) }} · near {{ town }}</p>
          <div class="kpi-big">{{ fmtQ(q).replace(/ .*/, '') }}<span>{{ fmtQ(q).replace(/^[^ ]* /, '') }} CH₄</span></div>
          <p class="kpi-delta">± {{ fmt(((t2?.detected ? t2.qSig : det.qSig) / q) * 100) }}% · {{ t2?.detected ? 'measured by the 60 m pass' : 'first estimate from the satellite' }}</p>
          <ol class="tiers">
            <li :class="{ done: stage >= 1 }"><i />Screened</li>
            <li :class="{ done: stage >= 2 }"><i />Pinned</li>
            <li :class="{ done: stage >= 4 }"><i />Confirmed</li>
          </ol>
        </div>
        <div class="glass twin-legend">
          <span><i class="lg-xch4" />tier 1 cells</span><span><i class="lg-post" />attribution</span><span v-if="t2"><i class="lg-xch4 fine" />60 m scene</span><span v-if="t2"><i class="lg-fac fleet" />sensor vehicle</span>
        </div>
      </div>

      <aside class="ask-donna deck wide" aria-label="Event">
        <div class="ad-head"><span class="ad-title">Alert #{{ det.id + 1 }}</span><span class="pill" :class="imp.tier === 'P1' ? 'pill-hot' : 'pill-muted'">{{ imp.tier }} · score {{ fmt(imp.score) }}</span></div>
        <div class="deck-body" ref="deck">
          <section class="step">
            <header><span class="step-n">1</span><h3>Satellite screen</h3><span class="muted small">TROPOMI-like, 5.6 km</span></header>
            <div class="facts-row">
              <span><b>{{ det.cells.length }}</b> cells</span><span><b>z {{ fmt(det.zMax, 1) }}</b> peak</span><span><b>Δχ² {{ fmt(det.dchi2) }}</b> vs no plume</span>
              <span><b>{{ fmt(det.ime / 1000, 1) }} t</b> excess CH₄</span><span><b>{{ fmt(D.wind.u, 1) }} m/s</b> from {{ compass(D.dirFrom) }}</span>
            </div>
            <p class="step-note">Rate from the integrated mass enhancement: Q = U<sub>eff</sub> · IME / L = <b>{{ fmtQ(det.q) }}</b> ± {{ fmt((det.qSig / det.q) * 100) }}%.</p>
          </section>

          <section class="step">
            <header><span class="step-n">2</span><h3>Who could it be?</h3><span class="muted small">Bayesian, wind-aware</span></header>
            <ul class="meters post">
              <li v-for="c in det.post.slice(0, 5)" :key="c.key">
                <span class="m-name"><strong>{{ c.label }}</strong><small>{{ c.label.startsWith(label(c.kind)) ? '' : `${label(c.kind)} · ` }}{{ fmt(c.dist / 1000, 1) }} km away</small></span>
                <span class="m-track"><span class="m-bar now" :style="{ width: `${c.p * 100}%` }" /></span><span class="m-val">{{ fmt(c.p * 100) }}%</span>
              </li>
            </ul>
            <p class="step-note">Every facility and every 1.5 km of pipeline gets a forward plume under today's wind, scaled to fit the pixels. The old rule (Unit8's) would blame the nearest facility: <b>{{ det.baseline?.name }}</b>, {{ fmt((det.baseline?.dist ?? 0) / 1000, 1) }} km from the peak.</p>
            <button v-if="!t2" class="btn btn-primary" :disabled="busy === 'image'" @click="task"><Icon name="sat" />{{ busy === 'image' ? 'Acquiring 60 m scene…' : 'Task a high-resolution pass' }}</button>
          </section>

          <section v-if="t2" class="step">
            <header><span class="step-n">3</span><h3>High-resolution pass</h3><span class="muted small">60 m pixels, 12 × 12 km</span></header>
            <template v-if="t2.detected && asset">
              <div class="verdict">
                <span class="v-kind">{{ label(asset.kind) }}</span>
                <strong>{{ asset.label }}</strong>
                <small>plume origin {{ fmt(asset.dist) }} m from it · {{ lat(t2.origin) }}</small>
              </div>
              <div class="facts-row"><span><b>{{ fmtQ(t2.q) }}</b> ± {{ fmt((t2.qSig / t2.q) * 100) }}%</span><span><b>{{ fmt(t2.mask.reduce((s, v) => s + v, 0)) }}</b> plume pixels</span></div>
              <p class="step-note" :class="baseRight ? '' : 'tone-hot'">{{ baseRight ? 'The nearest-facility rule happened to be right this time.' : `The nearest-facility rule would have sent the crew to ${det.baseline?.name}. Wrong site.` }}</p>
              <button v-if="!t3" class="btn btn-primary" @click="dispatch"><Icon name="truck" />Dispatch the nearest sensor vehicle</button>
            </template>
            <p v-else class="step-note">No plume in the 60 m scene: likely a transient release that has stopped, or a retrieval artefact. Keep watching.</p>
          </section>

          <section v-if="t3" class="step">
            <header><span class="step-n">4</span><h3>Fleet confirmation</h3><span class="muted small">Geotab GO + methane sensor</span></header>
            <div class="facts-row"><span><b>{{ t3.v.id }}</b> {{ t3.v.unit }}</span><span><b>{{ fmt(t3.km, 1) }} km</b> away</span><span><b>{{ fmt(t3.etaMin) }} min</b> ETA</span></div>
            <svg class="transect" :viewBox="`0 0 ${TW} ${TH}`" role="img" aria-label="Methane along the crosswind drive">
              <line :x1="0" :x2="TW" :y1="TH - 14 - ((2.52 - 1.9) / (tMax - 1.9)) * (TH - 24)" :y2="TH - 14 - ((2.52 - 1.9) / (tMax - 1.9)) * (TH - 24)" class="t-zero" />
              <path :d="tPath" class="t-plan" />
              <text x="0" :y="TH - 1" class="q-axis">−1.6 km</text><text :x="TW / 2" :y="TH - 1" class="q-axis" text-anchor="middle">crosswind road, {{ fmt(t3.range) }} m downwind</text><text :x="TW" :y="TH - 1" class="q-axis" text-anchor="end">+1.6 km</text>
              <text x="2" y="10" class="q-axis">{{ fmt(tMax, 0) }} ppm</text>
            </svg>
            <p class="step-note" v-if="drive >= 1"><b>{{ t3.confirmed ? 'Confirmed.' : 'Not confirmed.' }}</b> Peak +{{ fmt(t3.peak, 1) }} ppm over the 2.02 ppm background. The plume's width on the road puts the source {{ fmt(t3.range) }} m upwind: {{ lat(t3.pin) }}.</p>
            <p class="step-note" v-else>Driving to the crosswind road…</p>
            <details class="raw" v-if="drive >= 1"><summary>Telemetry (Geotab StatusData shape)</summary><pre>{{ JSON.stringify(logs, null, 2) }}</pre></details>
          </section>

          <section v-if="stage >= 2" class="step">
            <header><span class="step-n">{{ stage >= 4 ? 5 : 4 }}</span><h3>Impact and action</h3></header>
            <div class="facts-row">
              <span><b>{{ fmt(imp.tCO2eDay) }} t</b> CO₂e a day</span><span>each day = <b>{{ fmt(imp.cars) }}</b> cars for a year</span><span><b>{{ fmt(imp.pop / 1000, 1) }}k</b> people within 3 km</span>
            </div>
            <div class="draft"><div class="draft-head"><span>Operator notice</span><button class="btn btn-sm" @click="copy('op', notice)">{{ copied === 'op' ? 'Copied' : 'Copy' }}</button></div><p>{{ notice }}</p></div>
            <div class="draft"><div class="draft-head"><span>Community alert · Halton Environmental Network</span><button class="btn btn-sm" @click="copy('hen', hen)">{{ copied === 'hen' ? 'Copied' : 'Copy' }}</button></div><p>{{ hen }}</p></div>
          </section>

          <details class="raw truth" v-if="stage >= 2">
            <summary>Simulation check (ground truth, hidden from the pipeline)</summary>
            <p v-if="det.truth.src">True source: <b>{{ det.truth.src.label }}</b> at {{ fmtQ(det.truth.q) }}. Tier-2 origin error {{ t2?.errM != null ? `${fmt(t2.errM)} m` : '—' }}<template v-if="t3 && drive >= 1">, fleet pin error {{ fmt(t3.errM ?? 0) }} m</template>.</p>
            <p v-else>No simulated source explains this anomaly: a false alarm.</p>
          </details>
        </div>
        <div class="prefs-foot"><p>Back to the season map.</p><button class="btn btn-sm" @click="router.push('/watch')">Watch</button></div>
      </aside>
    </div>
  </RailShell>
</template>

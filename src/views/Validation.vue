<script setup lang="ts">
import { computed, ref, onBeforeUnmount } from 'vue';
import RailShell from '../components/RailShell.vue';
import { season, checks } from '../lib/store';
import { simulate, validate, fmt } from '../lib/plume';

// Every number here is scored against the simulation's hidden ground truth. Add seasons to tighten the error bars.
type V = ReturnType<typeof validate>;
const extra = ref<V[]>([]);
const running = ref(false);
let tm = 0;
function more(n = 8) {
  if (!season.value) return;
  running.value = true;
  let k = 0;
  const step = () => {
    extra.value = [...extra.value, validate(simulate(season.value!.region, 3000 + extra.value.length * 17))];
    if (++k < n) tm = window.setTimeout(step, 10); else running.value = false;
  };
  tm = window.setTimeout(step, 10);
}
onBeforeUnmount(() => clearTimeout(tm));
const all = computed(() => (checks.value ? [checks.value, ...extra.value] : []));
const sum = (f: (v: V) => number) => all.value.reduce((s, v) => s + f(v), 0);
const agg = computed(() => {
  const tp = sum((v) => v.truePos);
  return {
    seasons: all.value.length, det: sum((v) => v.detections), tp,
    base: sum((v) => v.attrBase * v.truePos) / Math.max(1, tp), t1: sum((v) => v.attrOurs * v.truePos) / Math.max(1, tp), t2: sum((v) => v.attrFinal * v.truePos) / Math.max(1, tp),
    q1: sum((v) => v.qWithin50 * v.truePos) / Math.max(1, tp),
    err: all.value.map((v) => v.t2ErrMedian).filter((x) => x > 0).sort((a, b) => a - b),
    qr: all.value.map((v) => v.t2QMedianRatio).filter((x) => x > 0).sort((a, b) => a - b),
    recall: all.value[0]?.recall.map((b, i) => ({ ...b, n: sum((v) => v.recall[i].n), hit: sum((v) => v.recall[i].hit) })) ?? [],
    pipe: sum((v) => v.pipelineLeaks),
  };
});
const mid = (a: number[]) => (a.length ? a[a.length >> 1] : 0);
const binLabel = (b: { lo: number; hi: number }) => (b.hi === Infinity ? `${b.lo / 1000}+ t/h` : `${b.lo / 1000}–${b.hi / 1000}`);
</script>

<template>
  <RailShell>
    <div class="dash solo">
      <div class="dash-main">
        <header class="dash-head">
          <div><h1 class="dash-title">Validation</h1><p class="dash-sub">Scored against the simulation's ground truth, which the pipeline never sees. {{ agg.seasons }} season{{ agg.seasons > 1 ? 's' : '' }}, {{ agg.det }} detections.</p></div>
          <button class="btn btn-primary" :disabled="running" @click="more()">{{ running ? `Simulating season ${agg.seasons + 1}…` : 'Run 8 more seasons' }}</button>
        </header>
        <section class="facts">
          <div class="fact"><span class="fact-value">{{ fmt((agg.tp / Math.max(1, agg.det)) * 100) }}<span>%</span></span><span class="fact-label">Precision: alerts that were real</span></div>
          <div class="fact"><span class="fact-value">{{ fmt(agg.t2 * 100) }}<span>%</span></span><span class="fact-label">Right source after the 60 m pass</span></div>
          <div class="fact"><span class="fact-value">{{ fmt(mid(agg.err)) }}<span>m</span></span><span class="fact-label">Median origin error, 60 m pass</span></div>
          <div class="fact"><span class="fact-value">{{ fmt(mid(agg.qr), 2) }}<span>×</span></span><span class="fact-label">Median measured ÷ true rate</span></div>
        </section>
        <div class="ov-grid">
          <section class="ov-card">
            <div class="ov-head"><h3>Who's leaking: attribution accuracy</h3><span>{{ agg.tp }} real plumes, {{ agg.pipe }} from pipelines</span></div>
            <ul class="meters compare">
              <li><span class="m-name">Nearest facility (Unit8)</span><span class="m-track"><span class="m-bar base" :style="{ width: `${agg.base * 100}%` }" /></span><span class="m-val">{{ fmt(agg.base * 100) }}%</span></li>
              <li><span class="m-name">Bayesian, satellite only</span><span class="m-track"><span class="m-bar t1" :style="{ width: `${agg.t1 * 100}%` }" /></span><span class="m-val">{{ fmt(agg.t1 * 100) }}%</span></li>
              <li><span class="m-name">+ 60 m pass, snapped to assets</span><span class="m-track"><span class="m-bar t2" :style="{ width: `${agg.t2 * 100}%` }" /></span><span class="m-val">{{ fmt(agg.t2 * 100) }}%</span></li>
            </ul>
            <p class="ov-foot">The nearest-facility rule can never blame a pipeline, and pipelines are where many of the big leaks are. At 5.6 km pixels the satellite only narrows the search, so the second pass makes the call.</p>
          </section>
          <section class="ov-card">
            <div class="ov-head"><h3>What the satellite can see</h3><span>recall by leak size, cloud-free days</span></div>
            <div class="recall">
              <div v-for="b in agg.recall" :key="b.lo"><b>{{ b.n ? fmt((b.hit / b.n) * 100) : '—' }}%</b><i :style="{ height: `${b.n ? (b.hit / b.n) * 100 : 0}%` }" /><span>{{ binLabel(b) }}</span><span>{{ b.hit }}/{{ b.n }}</span></div>
            </div>
            <p class="ov-foot">TROPOMI-class pixels catch the super-emitters (10 t/h and up) and miss small leaks. That's why Plume also surveys every facility at 60 m for the Facilities scorecard.</p>
          </section>
          <section class="ov-card ov-wide">
            <div class="ov-head"><h3>What we changed from Unit8's hack</h3><span>u8-hacktheclimate</span></div>
            <ol class="changes">
              <li><b>Rates, not just flags.</b> Integrated mass enhancement with an effective wind speed fitted on synthetic plumes (Varon et al. 2018's method) turns each anomaly into kg/h with an error bar. Satellite-only: {{ fmt(agg.q1 * 100) }}% of plumes within ±50%; after the 60 m pass, median {{ fmt(mid(agg.qr), 2) }}× the truth.</li>
              <li><b>Wind-aware Bayesian attribution.</b> Every facility and every 1.5 km of pipeline gets a forward plume under that day's wind, scaled to fit, weighted by a prior for its kind. This replaces "closest site to the cluster".</li>
              <li><b>A matched-filter test against false alarms.</b> An anomaly must fit a plume shape better than noise (Δχ² ≥ 25), on top of robust z-scores and a fitted background plane.</li>
              <li><b>Tip-and-cue.</b> The satellite cues a 60 m pass, which cues the nearest Geotab-connected vehicle with a methane sensor. A crosswind drive confirms the leak and ranges it from the plume's width.</li>
              <li><b>Real, local infrastructure.</b> 124 facilities and 1,115 km of pipeline around Halton from OpenStreetMap, a reported-vs-measured gap for every site, and drafted notices for operators and the community.</li>
            </ol>
          </section>
        </div>
      </div>
    </div>
  </RailShell>
</template>

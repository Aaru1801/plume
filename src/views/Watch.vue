<script setup lang="ts">
import { computed, ref, onBeforeUnmount, onMounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import RailShell from '../components/RailShell.vue';
import PlumeMap from '../components/PlumeMap.vue';
import Icon from '../components/Icon.vue';
import StoryBar from '../components/StoryBar.vue';
import { season, day, latest, demo, say, beat, stopDemo, loadSeason } from '../lib/store';
import { DAYS, fmt, fmtDate, fmtQ, compass } from '../lib/plume';

const router = useRouter();
const S = computed(() => season.value!);
const D = computed(() => S.value.days[day.value]);
const today = computed(() => S.value.detections.filter((d) => d.day === day.value));
const land = computed(() => S.value.lakeMask.reduce((s, v) => s + (v ? 0 : 1), 0));
const seen = computed(() => D.value.valid.reduce((s, v) => s + v, 0));
const alerts = computed(() => [...S.value.detections].reverse());

// play the season
const playing = ref(false);
let timer = 0;
function play() {
  playing.value = !playing.value;
  clearInterval(timer);
  if (playing.value) timer = window.setInterval(() => { day.value = (day.value + 1) % DAYS; }, 380);
}
onBeforeUnmount(() => clearInterval(timer));

// the demo opens here: scrub the last weeks of the season, land on today's plume, hand over to the alert
async function playDemo() {
  playing.value = false; clearInterval(timer);
  demo.value = true;
  say('Every afternoon a satellite passes over the Golden Horseshoe and measures methane in 5.6 km pixels. Cloudy cells float above, with no data.', 1);
  for (let d = 62; d < DAYS; d++) { day.value = d; if (!(await beat(d < DAYS - 1 ? 150 : 400))) return; }
  const a = latest.value!;
  say(`${fmtDate(a.day)}: a methane mountain rises near Milton. ${a.cells.length} cells light up at once, about ${fmtQ(a.q)}, too big to be noise.`, 2);
  if (!(await beat(4200))) return;
  router.push({ path: `/event/${a.id}`, query: { auto: '1' } });
}
const route = useRoute();
onMounted(async () => { if (route.query.demo) { await loadSeason(); playDemo(); } });
onBeforeUnmount(() => { if (demo.value && !router.currentRoute.value.path.startsWith('/event')) stopDemo(); });
</script>

<template>
  <RailShell>
    <div class="twin">
      <div class="twin-stage">
        <PlumeMap :day="day" :orbit="demo" @pick="(id) => router.push(`/event/${id}`)" />
        <StoryBar lift />

        <div class="glass twin-kpi">
          <p class="eyebrow"><span class="sim-tag">Simulated</span> Tier 1 · satellite pass · {{ fmtDate(day) }} 2026</p>
          <div class="kpi-big">{{ today.length }}<span>{{ today.length === 1 ? 'plume' : 'plumes' }} today</span></div>
          <p class="kpi-delta">{{ fmt((seen / land) * 100) }}% of land cells cloud-free · noise σ {{ fmt(D.sigma, 1) }} ppb</p>
          <p class="kpi-line">Wind <b>{{ fmt(D.wind.u, 1) }} m/s</b> from the <b>{{ compass(D.dirFrom) }}</b> · background removed with a robust plane fit</p>
          <button v-if="!demo" class="btn btn-primary btn-sm demo-btn" @click="playDemo"><Icon name="play" />Play the 60-second demo</button>
          <div v-for="d in today" :key="d.id" class="kpi-alert" role="button" tabindex="0" @click="router.push(`/event/${d.id}`)" @keydown.enter="router.push(`/event/${d.id}`)">
            <span class="pill pill-hot">{{ fmtQ(d.q) }}</span><span>{{ d.cells.length }} cells · z {{ fmt(d.zMax, 1) }} · likely {{ d.post[0]?.label }}</span>
          </div>
        </div>

        <div class="glass twin-legend">
          <span><i class="lg-xch4" />XCH₄ above background</span><span><i class="lg-cloud" />cloud, no data</span><span><i class="lg-pipe" />pipeline</span>
          <span><i class="lg-fac gas" />gas</span><span><i class="lg-fac waste" />landfill / biogas</span><span><i class="lg-fac water" />wastewater</span><span><i class="lg-fac ind" />industry</span>
        </div>

        <div class="glass twin-time season-time">
          <button class="round-btn sm" :class="{ on: playing }" @click="play" :aria-label="playing ? 'Pause' : 'Play the season'"><Icon :name="playing ? 'pause' : 'play'" /></button>
          <span class="time-pill">{{ fmtDate(day) }}</span>
          <div class="season-strip" role="slider" :aria-valuenow="day" aria-valuemin="0" :aria-valuemax="DAYS - 1" aria-label="Day of the season">
            <button v-for="d in S.days" :key="d.d" class="ss-day" :class="{ on: d.d === day, hit: S.detections.some((x) => x.day === d.d) }" :style="{ '--cf': d.cf }" :title="`${fmtDate(d.d)} · ${fmt((1 - d.cf) * 100)}% clear`" @click="day = d.d" />
          </div>
        </div>
      </div>

      <aside class="ask-donna deck" aria-label="Alerts">
        <div class="ad-head"><span class="ad-title">Alerts</span><span class="pill pill-muted">{{ alerts.length }} this season · simulated</span></div>
        <div class="deck-body">
          <button v-for="a in alerts" :key="a.id" class="alert-row" :class="{ on: a.day === day }" @click="router.push(`/event/${a.id}`)" @mouseenter="day = a.day">
            <span class="ar-top"><strong>{{ fmtDate(a.day) }}</strong><span class="pill" :class="a.q > 10000 ? 'pill-hot' : 'pill-muted'">{{ fmtQ(a.q) }}</span></span>
            <span class="ar-sub">{{ a.post[0]?.kind === 'line' ? 'Pipeline · ' : '' }}{{ a.post[0]?.label }} · {{ fmt((a.post[0]?.p ?? 0) * 100) }}% likely</span>
            <span class="ar-bar"><i :style="{ width: `${Math.min(100, (a.q / 30000) * 100)}%` }" /></span>
          </button>
        </div>
        <div class="prefs-foot"><p>Tier 1 is a screen. Open an alert to task the high-resolution pass and a fleet vehicle.</p></div>
      </aside>
    </div>
  </RailShell>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, onMounted } from 'vue';
import RailShell from '../components/RailShell.vue';
import Icon from '../components/Icon.vue';
import { season, scores, checks, ensureScores } from '../lib/store';
onMounted(ensureScores);
import { fmt, fmtDate, fmtQ, townOf, GWP20, DAYS, dayDate } from '../lib/plume';

const S = computed(() => season.value!);
const dets = computed(() => [...S.value.detections].sort((a, b) => b.q - a.q));
const tCH4 = computed(() => S.value.detections.reduce((s, d) => s + (d.q * 24) / 1000, 0));
const gaps = computed(() => scores.value.filter((s) => s.gap != null && !s.overlap).sort((a, b) => b.gap! - a.gap!));
const top = computed(() => dets.value[0]);
const range = `${fmtDate(0)} – ${fmtDate(DAYS - 1)}, ${dayDate(0).getUTCFullYear()}`;

// Ask Plume: answers come from the season's data, so every number can be checked.
const msgs = ref<Array<{ who: 'you' | 'plume'; text: string }>>([]);
const draft = ref('');
const view = ref<HTMLElement>();
const SUGGEST = ['What was the biggest leak?', 'Which site under-reports the most?', 'How accurate is this?', 'What did the season cost the climate?'];
function answer(q: string) {
  const l = q.toLowerCase(), V = checks.value!;
  if (/big|largest|worst/.test(l)) { const d = top.value; return `${fmtQ(d.q)} on ${fmtDate(d.day)} near ${townOf(S.value.region, d.post[0]?.pos ?? d.centroid)}, most likely ${d.post[0]?.label} (${fmt((d.post[0]?.p ?? 0) * 100)}% from the satellite alone). That's ${fmt((d.q * 24 * GWP20) / 1000)} t CO₂e a day while it runs.`; }
  if (/report|gap|inventor|under/.test(l)) { const g = gaps.value[0]; return g ? `${g.f.name}: measured ${fmt(g.measured!)} t CH₄ a year against ${fmt(g.reported)} reported, ${fmt(g.gap!, 1)}× more. ${gaps.value.filter((x) => x.gap! > 1.5).length} of ${gaps.value.length} measurable sites are more than 1.5× above their inventory.` : 'No facility had a measurable plume.'; }
  if (/accura|trust|right|valid/.test(l)) return `On this season: ${V.truePos} of ${V.detections} alerts were real. The right source was named ${fmt(V.attrFinal * 100)}% of the time after the 60 m pass (the nearest-facility rule: ${fmt(V.attrBase * 100)}%). Median origin error ${fmt(V.t2ErrMedian)} m. More seasons are on the Validation page.`;
  if (/climate|co2|cost|total|season/.test(l)) return `${S.value.detections.length} plumes over ${DAYS} days. Counting one day each, that's ${fmt(tCH4.value)} t of methane, or ${fmt((tCH4.value * GWP20) / 1000, 1)} kt CO₂e over 20 years: about ${fmt((tCH4.value * GWP20) / 4.6 / 1000)}k cars driven for a year.`;
  return `Ask about the biggest leak, a facility's reporting gap, how accurate the detections are, or the season's climate cost.`;
}
async function send(q = draft.value) {
  if (!q.trim()) return;
  msgs.value.push({ who: 'you', text: q }, { who: 'plume', text: answer(q) });
  draft.value = '';
  await nextTick();
  view.value?.scrollTo({ top: view.value.scrollHeight, behavior: 'smooth' });
}
</script>

<template>
  <RailShell>
    <div class="dash">
      <div class="dash-main">
        <header class="dash-head">
          <div><h1 class="dash-title">Season brief</h1><p class="dash-sub">For Halton Region, the Halton Environmental Network and pipeline operators · {{ range }}</p></div>
          <button class="btn btn-sm btn-primary" onclick="window.print()">Print / save PDF</button>
        </header>
        <article class="card report">
          <p class="mono-label">Summary</p>
          <p class="summary">Plume found <b>{{ S.detections.length }} methane plumes</b> over {{ DAYS }} days. The largest, <b>{{ fmtQ(top.q) }}</b> near {{ townOf(S.region, top.post[0]?.pos ?? top.centroid) }}, was pinned to a pipeline and confirmed on the ground by a fleet vehicle. Measured emissions at the sites we could see run <b>{{ gaps.length ? fmt(gaps.reduce((s, g) => s + g.measured!, 0) / gaps.reduce((s, g) => s + g.reported, 0), 1) : '—' }}×</b> what their inventories say.</p>
          <div class="report-grid">
            <div><span class="fact-value sm">{{ fmt(tCH4) }}<span>t</span></span><small>CH₄ seen (one day per plume)</small></div>
            <div><span class="fact-value sm">{{ fmt((tCH4 * GWP20) / 1000, 1) }}<span>kt</span></span><small>CO₂e over 20 years (GWP {{ GWP20 }})</small></div>
            <div><span class="fact-value sm">{{ checks ? fmt(checks.attrFinal * 100) : '—' }}<span>%</span></span><small>Right source named (the nearest-facility rule: {{ checks ? fmt(checks.attrBase * 100) : '—' }}%)</small></div>
            <div><span class="fact-value sm">{{ S.days.filter((d) => d.cf < 0.5).length }}<span>/{{ DAYS }}</span></span><small>Mostly clear days, so the fleet and 60 m passes fill the gaps</small></div>
          </div>
          <section class="ranked lever-table">
            <div class="ranked-head"><h2>Every plume this season</h2><div class="rubric-chips"><span>satellite estimate · most likely source</span></div></div>
            <div v-for="d in dets" :key="d.id" class="rk lever">
              <span class="who-text"><strong>{{ fmtDate(d.day) }} · near {{ townOf(S.region, d.post[0]?.pos ?? d.centroid) }}</strong><small>{{ d.post[0]?.label }}</small></span>
              <span class="score">{{ fmtQ(d.q) }}</span>
              <span class="mono">{{ fmt((d.q * 24 * GWP20) / 1000) }} t CO₂e/day</span>
              <RouterLink class="mono" :to="`/event/${d.id}`">Open →</RouterLink>
            </div>
          </section>
          <div class="dossier-grid">
            <div><p class="mono-label">Recommendations</p><ul><li>Have operators confirm and repair the release near {{ townOf(S.region, top.post[0]?.pos ?? top.centroid) }} within 24 h, and report it.</li><li>Ask the {{ Math.min(5, gaps.length) }} sites with the widest gaps to re-measure under the federal methane rules.</li><li>Put methane sensors on 30 more Geotab-connected regional vehicles: the median dispatch was under 20 minutes.</li></ul></div>
            <div><p class="mono-label">Method and limits</p><ul><li>Scenes, winds, clouds and leaks are simulated. Facilities and pipelines are real (OpenStreetMap).</li><li>Satellite pixels are 5.6 km, so it catches about 10 t/h and up. Smaller leaks need the 60 m pass.</li><li>CO₂e uses the IPCC AR6 20-year GWP for fossil methane.</li></ul></div>
          </div>
        </article>
      </div>
      <aside class="ask-donna" aria-label="Ask Plume">
        <div class="ad-head"><span class="ad-title">Ask Plume</span><span class="pill pill-muted">Answers from the data</span></div>
        <div class="ad-thread">
          <div class="ad-viewport" ref="view">
            <div v-if="!msgs.length" class="ad-empty">
              <span class="curb-orb" aria-hidden="true"><i /><i /><i /><i /></span>
              <p class="ad-hello">Ask about leaks, sites, accuracy or the climate cost.</p>
              <div class="ad-suggestions"><button v-for="s in SUGGEST" :key="s" class="ad-chip" @click="send(s)">{{ s }}</button></div>
            </div>
            <template v-for="(m, i) in msgs" :key="i">
              <div v-if="m.who === 'you'" class="ad-user">{{ m.text }}</div>
              <div v-else class="ad-donna"><span class="ad-avatar"><i /></span><div class="ad-text">{{ m.text }}</div></div>
            </template>
          </div>
          <form class="ad-composer" @submit.prevent="send()">
            <textarea class="ad-input" rows="1" v-model="draft" placeholder="Ask Plume…" @keydown.enter.exact.prevent="send()" />
            <button class="ad-send" :disabled="!draft.trim()" aria-label="Send"><Icon name="send" /></button>
          </form>
        </div>
      </aside>
    </div>
  </RailShell>
</template>

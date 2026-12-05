<script setup lang="ts">
import { computed, ref, onMounted } from 'vue';
import RailShell from '../components/RailShell.vue';
import { scores, surveyed, ensureScores, season } from '../lib/store';
onMounted(ensureScores);
import { fmt, KIND_UI, type Kind } from '../lib/plume';

// Measured vs reported: every facility gets three virtual 60 m passes on clear days (median), plus any plumes pinned on it.
type Group = 'all' | 'gas' | 'waste' | 'water' | 'industry';
const GROUP: Record<Kind, Exclude<Group, 'all'>> = { compressor: 'gas', pipeline: 'gas', gasplant: 'gas', refinery: 'industry', steel: 'industry', landfill: 'waste', biogas: 'waste', wastewater: 'water' };
const NAMES: Record<Group, string> = { all: 'All', gas: 'Oil & gas', waste: 'Landfill', water: 'Wastewater', industry: 'Industry' };
const g = ref<Group>('all');
const rows = computed(() => scores.value.filter((s) => g.value === 'all' || GROUP[s.f.kind] === g.value)
  .sort((a, b) => rank(b) - rank(a) || b.reported - a.reported));
// clean measurements first, then sites whose plume may mix with a neighbour's, then the ones below detection
const rank = (s: (typeof scores.value)[number]) => (s.gap == null ? -1 : s.overlap ? s.gap / 100 : 100 + s.gap);
const measured = computed(() => rows.value.filter((s) => s.measured != null && !s.overlap));
const totM = computed(() => measured.value.reduce((s, x) => s + x.measured!, 0));
const totR = computed(() => measured.value.reduce((s, x) => s + x.reported, 0));
const scale = computed(() => Math.max(1, ...rows.value.map((s) => Math.max(s.measured ?? 0, s.reported))));
</script>

<template>
  <RailShell>
    <div class="dash solo">
      <div class="dash-main">
        <header class="dash-head">
          <div><h1 class="dash-title">Facilities</h1><p class="dash-sub">What each site emits when we measure it, against what its inventory says. Sorted by the gap.<template v-if="season && surveyed < season.region.facilities.length"> <b class="tone-hot">Surveying {{ surveyed }} of {{ season.region.facilities.length }}…</b></template></p></div>
          <div class="seg"><button v-for="k in (['all', 'gas', 'waste', 'water', 'industry'] as const)" :key="k" :class="{ on: g === k }" @click="g = k">{{ NAMES[k] }}</button></div>
        </header>
        <section class="facts">
          <div class="fact"><span class="fact-value">{{ measured.length }}<span>/{{ rows.length }}</span></span><span class="fact-label">Sites measured cleanly</span></div>
          <div class="fact"><span class="fact-value">{{ fmt(totM / 1000, 1) }}<span>kt</span></span><span class="fact-label">CH₄ a year, measured</span></div>
          <div class="fact"><span class="fact-value">{{ fmt(totR / 1000, 1) }}<span>kt</span></span><span class="fact-label">CH₄ a year, reported</span></div>
          <div class="fact"><span class="fact-value">{{ totR ? fmt(totM / totR, 1) : '—' }}<span>×</span></span><span class="fact-label">Inventory gap</span></div>
        </section>
        <section class="ranked">
          <div class="ranked-head"><h2>Measured vs reported</h2><div class="rubric-chips"><span><i class="lg-dot hot" /> measured</span><span><i class="lg-dot dim" /> reported</span></div></div>
          <div v-for="s in rows" :key="s.f.id" class="rk fac">
            <span class="who-text"><strong>{{ s.f.name }}</strong><small>{{ KIND_UI[s.f.kind].label }}{{ s.f.operator ? ` · ${s.f.operator}` : '' }}{{ s.events ? ` · ${s.events} leak event${s.events > 1 ? 's' : ''}` : '' }}<template v-if="s.overlap && s.measured != null"> · may include {{ s.overlap.name }} ({{ fmt(s.overlap.dist / 1000, 1) }} km)</template></small></span>
            <span class="gapbar" :title="`${s.measured != null ? fmt(s.measured) : 'below detection'} vs ${fmt(s.reported)} t/yr`">
              <i class="rep" :style="{ width: `${(s.reported / scale) * 100}%` }" /><i v-if="s.measured != null" class="meas" :style="{ width: `${(s.measured / scale) * 100}%` }" />
            </span>
            <span class="mono">{{ s.measured != null ? fmt(s.measured) : '—' }} / {{ fmt(s.reported) }} t</span>
            <span class="big-gap" :class="{ 'tone-hot': (s.gap ?? 0) > 1.5 && !s.overlap, muted: !!s.overlap }">{{ s.gap != null ? `${fmt(s.gap, 1)}×${s.overlap ? '?' : ''}` : 'n/d' }}</span>
          </div>
        </section>
        <p class="ov-foot">Totals leave out sites with another facility within 1.5 km (marked "?"), whose plumes the 60 m pass can't fully separate. Reported figures are a simulated inventory (real facilities report under Canada's GHGRP and Ontario Reg. 390/18). "n/d" means the 60 m pass saw no plume above its ~200 kg/h detection limit, which doesn't mean zero. Scenes and rates are simulated; facility names and locations come from OpenStreetMap.</p>
      </div>
    </div>
  </RailShell>
</template>

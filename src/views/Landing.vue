<script setup lang="ts">
import { onMounted, onBeforeUnmount, computed } from 'vue';
import BrandMark from '../components/BrandMark.vue';
import ThemeButton from '../components/ThemeButton.vue';
import Icon from '../components/Icon.vue';
import PlumeMap from '../components/PlumeMap.vue';
import { loadSeason, latest, season, checks, day } from '../lib/store';
import { tier2, snap, taskPoint, townOf, fmt, fmtQ, fmtDate } from '../lib/plume';

const SPONSORS = ['Geotab', 'Halton Environmental Network', 'Deloitte', 'Shopify', 'University of Waterloo', 'Toronto Metropolitan', 'Brock University', 'Art of Problem Solving', 'Vue School', '.xyz', 'Emkal'];
function onScroll() {
  document.documentElement.style.setProperty('--p', Math.min(1, Math.max(0, scrollY / (innerHeight * 0.9))).toFixed(4));
}
onMounted(() => { loadSeason(); onScroll(); addEventListener('scroll', onScroll, { passive: true }); });
onBeforeUnmount(() => { removeEventListener('scroll', onScroll); document.documentElement.style.removeProperty('--p'); });
const hero = computed(() => {
  const d = latest.value, S = season.value;
  if (!d || !S) return null;
  const t2 = tier2(S, S.days[d.day], taskPoint(d), 5 + d.id, null);
  return { d, t2, asset: snap(S.region, t2.origin), town: townOf(S.region, t2.origin) };
});
</script>

<template>
  <div class="shell shell-landing curb-landing">
    <div class="scene" aria-hidden="true">
      <!-- Prove it's push-in scene, but the backdrop is the live 3D methane map, slowly orbiting -->
      <div class="scene-zoom"><div class="scene-art scene-map"><PlumeMap v-if="season" :day="day" orbit backdrop /></div></div>
      <div class="scene-shade" /><div class="scene-veil" />
    </div>
    <nav class="topbar">
      <RouterLink class="brand" to="/"><BrandMark />Plume</RouterLink>
      <div class="nav-links">
        <RouterLink to="/watch">Watch</RouterLink>
        <RouterLink to="/validation">Validation</RouterLink>
        <ThemeButton />
      </div>
    </nav>
    <main class="page">
      <div class="landing">
        <section class="hero curb-hero">
          <div class="hero-inner">
            <p class="event-name">Hack the Ridge 2026 · Golden Horseshoe, Ontario</p>
            <h1 class="hero-title">Find the methane leak. <span>Pin it. Send the nearest truck.</span></h1>
            <p class="hero-lede">
              Over 20 years, methane warms the planet 82 times more than CO₂, and a few big leaks do most of the damage. Plume screens every
              satellite pass over 124 real facilities and 1,115 km of pipeline around Halton. It works out who is leaking and how much, then sends
              the closest Geotab-connected vehicle to confirm it on the ground.
            </p>
            <div class="landing-actions">
              <RouterLink :to="hero ? `/event/${hero.d.id}` : '/event'" class="btn btn-hero">Open today's alert <span class="btn-arrow"><Icon name="arrow" /></span></RouterLink>
              <RouterLink :to="{ path: '/watch', query: { demo: '1' } }" class="btn btn-hero-ghost"><Icon name="play" /> Play the 60-second demo</RouterLink>
            </div>
            <div class="hero-preview" aria-label="Today's alert">
              <div class="hp-orb">
                <span class="curb-orb big" aria-hidden="true"><i /><i /><i /><i /></span>
                <span class="hp-caption">satellite → 60 m pass → fleet</span>
              </div>
              <div class="hp-card">
                <div class="hp-head"><span>{{ hero ? `${fmtDate(hero.d.day)} · near ${hero.town}` : 'Simulating the season…' }}</span><span class="pill pill-pass" v-if="hero">P1</span></div>
                <ul class="hp-scores" v-if="hero">
                  <li><span>Satellite estimate</span><b>{{ fmtQ(hero.d.q) }}</b><i class="hp-play">5.6 km pixels</i></li>
                  <li><span>60 m pass</span><b>{{ fmtQ(hero.t2.q) }}</b><i class="hp-play">± {{ fmt((hero.t2.qSig / hero.t2.q) * 100) }}%</i></li>
                  <li><span>Source</span><b>{{ hero.asset.type === 'pipe' ? 'Gas pipeline' : hero.asset.label }}</b><i class="hp-play">{{ fmt(hero.asset.dist) }} m</i></li>
                </ul>
                <ul class="hp-scores" v-else><li><span>Loading…</span><b /><i /></li></ul>
                <div class="hp-approve"><span>Nearest-facility rule: {{ hero?.d.baseline?.name ?? '…' }}. Wrong site.</span><span class="hp-btns"><strong>Dispatch</strong></span></div>
              </div>
            </div>
          </div>
        </section>

        <section class="l-section">
          <h2 class="l-title">Three looks, each sharper. <span>Each one cues the next.</span></h2>
          <div class="flow" aria-label="Satellite to imager to fleet">
            <div class="flow-node"><div class="flow-vis"><Icon name="sat" /></div><span>Screen 400 cells a day</span></div>
            <i class="flow-line" />
            <div class="flow-node flow-hub"><div class="flow-vis"><span class="curb-orb big"><i /><i /><i /><i /></span></div><span>Pin it at 60 m</span></div>
            <i class="flow-line" />
            <div class="flow-node"><div class="flow-vis"><Icon name="truck" /></div><span>Confirm from the road</span></div>
          </div>
        </section>

        <section class="facts">
          <div class="fact"><span class="fact-value">124</span><span class="fact-label">Real facilities from OpenStreetMap</span></div>
          <div class="fact"><span class="fact-value">1,115<span>km</span></span><span class="fact-label">Of gas and oil pipeline watched</span></div>
          <div class="fact"><span class="fact-value">{{ checks ? fmt(checks.attrFinal * 100) : '—' }}<span>%</span></span><span class="fact-label">Right source named (nearest-facility rule: {{ checks ? fmt(checks.attrBase * 100) : '—' }}%)</span></div>
          <div class="fact"><span class="fact-value">{{ checks ? fmt(checks.t2ErrMedian) : '—' }}<span>m</span></span><span class="fact-label">Median error placing the leak</span></div>
        </section>

        <section class="l-section">
          <h2 class="l-title">Hack the Ridge 2026 <span>sponsors</span></h2>
          <ul class="sponsor-row"><li v-for="n in SPONSORS" :key="n">{{ n }}</li></ul>
        </section>
        <footer class="l-foot">
          <p>Plume · built in one day at Hack the Ridge 2026, building on Unit8's u8-hacktheclimate. Scenes, winds and leaks are simulated; infrastructure © OpenStreetMap contributors (ODbL), tiles OpenFreeMap.</p>
        </footer>
      </div>
    </main>
  </div>
</template>

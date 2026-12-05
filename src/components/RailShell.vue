<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRoute } from 'vue-router';
import BrandMark from './BrandMark.vue';
import ThemeButton from './ThemeButton.vue';
import Icon from './Icon.vue';
import { loadSeason, loading, season, latest } from '../lib/store';
import { fmt, fmtDate, fmtQ, townOf, DAYS, GWP20 } from '../lib/plume';

// Donna's founder rail: full-height sidebar, icon nav, quiet sections, profile pinned at the bottom.
const route = useRoute();
const collapsed = ref(false);
onMounted(loadSeason);
const NAV = [
  { to: '/watch', label: 'Watch', icon: 'sat' },
  { to: '/event', label: 'Latest event', icon: 'pin' },
  { to: '/facilities', label: 'Facilities', icon: 'factory' },
  { to: '/validation', label: 'Validation', icon: 'shield' },
  { to: '/brief', label: 'Brief', icon: 'doc' },
];
const stats = computed(() => {
  const S = season.value;
  if (!S) return null;
  const t = S.detections.reduce((s, d) => s + (d.q * 24) / 1000, 0); // tonnes CH4 if each lasted a day
  return { n: S.detections.length, t, co2e: t * GWP20, clear: S.days.filter((d) => d.cf < 0.5).length };
});
</script>

<template>
  <div class="shell shell-rail">
    <main class="page page-rail">
      <div class="founder-layout" :class="{ collapsed }">
        <nav class="rail" aria-label="Plume">
          <div class="rail-top">
            <RouterLink class="rail-brand" to="/"><BrandMark /><span class="rail-hide">Plume</span></RouterLink>
            <button class="rail-btn" @click="collapsed = !collapsed" :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></svg>
            </button>
          </div>
          <div class="rail-company"><span class="rail-avatar">GH</span><span class="rail-company-select rail-hide">Golden Horseshoe</span></div>
          <div class="rail-nav">
            <RouterLink v-for="n in NAV" :key="n.to" :to="n.to" class="rail-item" :class="{ on: route.path === n.to || (n.to === '/event' && route.path.startsWith('/event')) }">
              <span class="rail-icon"><Icon :name="n.icon" /></span><span class="rail-text rail-hide">{{ n.label }}</span>
            </RouterLink>
          </div>
          <div class="rail-scroll rail-hide">
            <div class="rail-section" v-if="stats">
              <span class="rail-label">Season · {{ DAYS }} days</span>
              <div class="rail-item text"><span class="rail-text">Plumes detected</span><span class="rail-count">{{ stats.n }}</span></div>
              <div class="rail-item text"><span class="rail-text">Cloud-free days</span><span class="rail-count">{{ stats.clear }}</span></div>
              <div class="rail-item text"><span class="rail-text">CH₄ seen (1 day each)</span><span class="rail-count">{{ fmt(stats.t) }} t</span></div>
              <div class="rail-item text"><span class="rail-text">CO₂e (20-yr)</span><span class="rail-count">{{ fmt(stats.co2e / 1000, 1) }} kt</span></div>
            </div>
            <div class="rail-section" v-if="latest">
              <span class="rail-label">Open alert</span>
              <RouterLink :to="`/event/${latest.id}`" class="rail-item text"><span class="rail-text">{{ fmtDate(latest.day) }} · {{ townOf(season!.region, latest.post[0]?.pos ?? latest.centroid) }}</span><span class="rail-count tone-hot">{{ fmtQ(latest.q) }}</span></RouterLink>
            </div>
            <div class="rail-section">
              <span class="rail-label">Data</span>
              <div class="rail-item text dim"><span class="rail-text">124 facilities and 1,115 km of pipeline from OpenStreetMap. Scenes are simulated.</span></div>
            </div>
          </div>
          <div class="rail-foot">
            <div class="rail-me"><span class="rail-avatar round">HE</span><span class="rail-me-text rail-hide"><strong>Methane analyst</strong><small>{{ loading ? 'Simulating the season…' : 'Watching 400 cells' }}</small></span></div>
            <ThemeButton />
          </div>
        </nav>
        <div class="founder-main">
          <div v-if="loading" class="empty"><span class="curb-orb big"><i /><i /><i /><i /></span><p>Simulating 90 days of satellite passes…</p></div>
          <slot v-else />
        </div>
      </div>
    </main>
  </div>
</template>

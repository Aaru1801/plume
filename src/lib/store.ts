import { computed, ref, shallowRef } from 'vue';
import { simulate, tidy, fleet, scoreOne, validate, DAYS, type Region, type Season, type Vehicle, type Detection, type Score } from './plume';

// The region loads once (public/region.json, baked from OpenStreetMap); the whole 90-day season is simulated from it.
export const season = shallowRef<Season | null>(null);
export const vehicles = shallowRef<Vehicle[]>([]);
export const loading = ref(true);
let pending: Promise<void> | null = null;
export function loadSeason() {
  pending ??= fetch('./region.json')
    .then((r) => r.json())
    .then((R: Region) => {
      tidy(R);
      season.value = simulate(R);
      vehicles.value = fleet(R);
      loading.value = false;
    });
  return pending;
}

export const day = ref(DAYS - 1);
export const latest = computed<Detection | null>(() => season.value?.detections.at(-1) ?? null);
// facility surveys run a few per frame so the page never freezes; views show progress while they fill in
export const scores = shallowRef<Score[]>([]);
export const surveyed = ref(0);
let surveying = false;
export async function ensureScores() {
  await loadSeason();
  if (surveying || surveyed.value) return;
  surveying = true;
  const S = season.value!, out: Score[] = [];
  for (let i = 0; i < S.region.facilities.length; i++) {
    out.push(scoreOne(S, S.region.facilities[i], i));
    if (i % 6 === 5) { surveyed.value = i + 1; scores.value = [...out]; await new Promise((r) => setTimeout(r, 0)); }
  }
  scores.value = out; surveyed.value = out.length;
}
export const checks = computed(() => (season.value ? validate(season.value) : null));

export const theme = ref<'dark' | 'light'>(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
export function toggleTheme() {
  theme.value = theme.value === 'light' ? 'dark' : 'light';
  if (theme.value === 'light') document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
  localStorage.setItem('plume.theme', theme.value);
}

// ---- the cinematic demo: one narrated run from the season map to a confirmed, reported leak ----
export const STORY_STEPS = 7;
export const story = ref<{ text: string; n: number } | null>(null);
export const demo = ref(false);
export const say = (text: string, n: number) => { story.value = { text, n }; };
/** Wait, then report whether the demo is still running (Skip stops it). */
export const beat = (ms: number) => new Promise<boolean>((r) => setTimeout(() => r(demo.value), ms));
export function stopDemo() { demo.value = false; story.value = null; }

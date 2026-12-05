<script setup lang="ts">
defineProps<{ name: string }>();
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="18" height="18">
    <template v-if="name === 'arrow'"><path d="M7 17L17 7M9 7h8v8" /></template>
    <template v-else-if="name === 'live'"><circle cx="12" cy="12" r="3" /><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" /></template>
    <template v-else-if="name === 'calc'"><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M8.5 7.5h7M8.5 12h1M12 12h1M15.5 12h0M8.5 16h1M12 16h1M15.5 16h0" /></template>
    <template v-else-if="name === 'car'"><path d="M5 16V11l2-5h10l2 5v5" /><path d="M3 16h18v3H3zM7 19v1M17 19v1M5 11h14" /></template>
    <template v-else-if="name === 'gift'"><rect x="4" y="9" width="16" height="11" rx="1.5" /><path d="M3 9h18M12 9v11M12 9c-2-4-6-4-6-1.5S10 9 12 9c2 0 6 1 6-1.5S14 5 12 9" /></template>
    <template v-else-if="name === 'doc'"><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M10 13h6M10 17h6" /></template>
    <template v-else-if="name === 'play'"><path d="M8 5l11 7-11 7z" fill="currentColor" /></template>
    <template v-else-if="name === 'pause'"><path d="M8 5v14M16 5v14" /></template>
    <template v-else-if="name === 'sun'"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></template>
    <template v-else-if="name === 'moon'"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></template>
    <template v-else-if="name === 'send'"><path d="M12 19V5M5 12l7-7 7 7" /></template>
    <template v-else-if="name === 'check'"><path d="M5 12.5l4.5 4.5L19 7" /></template>
    <template v-else-if="name === 'spark'"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6" /><circle cx="12" cy="12" r="2.5" /></template>
    <template v-else-if="name === 'sat'"><path d="M13 7l4 4-6 6-4-4z" /><path d="M9 5l2 2M5 9l2 2M15 13l2 2M13 17l2 2M4 20l4-4" /><path d="M17 3a4 4 0 0 1 4 4" /></template>
    <template v-else-if="name === 'pin'"><path d="M12 21s-6-5.5-6-11a6 6 0 1 1 12 0c0 5.5-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></template>
    <template v-else-if="name === 'factory'"><path d="M3 20V10l5 3V10l5 3V6h3l1 7h4v7z" /><path d="M7 17h2M12 17h2M17 17h1" /></template>
    <template v-else-if="name === 'truck'"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z" /><circle cx="7" cy="18" r="1.6" /><circle cx="17" cy="18" r="1.6" /></template>
    <template v-else-if="name === 'shield'"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" /><path d="M9 12l2 2 4-4" /></template>
    <template v-else-if="name === 'home'"><path d="M4 11l8-7 8 7v9H4z" /><path d="M10 20v-5h4v5" /></template>
  </svg>
</template>

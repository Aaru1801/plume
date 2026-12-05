<script setup lang="ts">
import Icon from './Icon.vue';
import { theme, toggleTheme } from '../lib/store';
</script>
<template>
  <button class="icon-btn" @click="toggleTheme" :aria-label="`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`" title="Toggle theme">
    <Icon :name="theme === 'light' ? 'moon' : 'sun'" />
  </button>
</template>

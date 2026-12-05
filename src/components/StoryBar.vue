<script setup lang="ts">
import { story, demo, stopDemo, STORY_STEPS } from '../lib/store';
defineProps<{ lift?: boolean }>();
</script>

<template>
  <Transition name="story">
    <div v-if="story" :key="story.n" class="glass story" :class="{ lift }" role="status" aria-live="polite">
      <span class="story-n">{{ story.n }}/{{ STORY_STEPS }}</span>
      <p>{{ story.text }}</p>
      <button v-if="demo" class="btn btn-sm" @click="stopDemo">Skip</button>
      <span class="story-bar"><i :style="{ width: `${(story.n / STORY_STEPS) * 100}%` }" /></span>
    </div>
  </Transition>
</template>

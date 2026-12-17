<script setup lang="ts">
import { ref } from 'vue';
import Markdown from './Markdown.vue';
import type { Slide } from './session';

document.title = 'Mobber — Projector';
function read(): Slide | null { return JSON.parse(localStorage.getItem('mobber.room') || 'null'); }
const slide = ref(read());
window.addEventListener('storage', e => {
  if (e.key === 'mobber.room') { slide.value = read(); window.scrollTo(0, 0); }
});
</script>

<template>
  <main class="projector">
    <div class="brand"><img src="/mark.svg" alt="">Mobber</div>
    <section v-if="slide" aria-live="polite">
      <p>{{ slide.title }} &nbsp; / &nbsp; {{ slide.approved ? 'Approved by the team' : 'For discussion' }}</p>
      <h1>{{ slide.heading }}</h1>
      <p v-if="slide.approved" class="decision">{{ slide.text }}</p>
      <Markdown v-else :text="slide.text" />
    </section>
    <section v-else class="waiting">
      <h1>Ready for discussion</h1>
      <p>Shared designs, checkpoints and decisions will appear here.</p>
    </section>
  </main>
</template>

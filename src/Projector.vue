<script setup lang="ts">
import { ref } from 'vue';
import Board from './Board.vue';
import Markdown from './Markdown.vue';
import { roomKey, type Room } from './board';
import { timestamp } from './session';

document.title = 'Mobber — Projector';
function read(): Room | null { return JSON.parse(localStorage.getItem(roomKey) || 'null'); }
const room = ref(read());
window.addEventListener('storage', e => {
  if (e.key !== roomKey && e.key !== null) return;
  const next = read();
  if (!next || !room.value || 'board' in next !== ('board' in room.value) ||
    ('slide' in next && 'slide' in room.value && next.slide.text !== room.value.slide.text)) window.scrollTo(0, 0);
  room.value = next;
});
</script>

<template>
  <main class="projector">
    <header>
      <div class="brand"><img src="/mark.svg" alt="">Mobber</div>
      <template v-if="room">
        <h1>{{ 'board' in room ? room.board.title : room.slide.title }}</h1>
        <span v-if="'board' in room && room.board.checkpoint">
          Last checkpoint {{ new Date(room.board.checkpoint).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}
        </span>
        <span class="clock" :class="{ live: room.capture === 'Recording' || room.capture === 'Introducing' }">
          {{ room.capture }} {{ timestamp(room.seconds) }}
        </span>
      </template>
    </header>
    <section v-if="!room" class="waiting">
      <h1>Ready for discussion</h1>
    </section>
    <Board v-else-if="'board' in room" :board="room.board" />
    <section v-else class="slide" aria-live="polite">
      <p>{{ room.slide.approved ? 'Approved by the team' : 'For discussion' }}</p>
      <h1>{{ room.slide.heading }}</h1>
      <p v-if="room.slide.approved" class="decision">{{ room.slide.text }}</p>
      <Markdown v-else :text="room.slide.text" />
    </section>
  </main>
</template>

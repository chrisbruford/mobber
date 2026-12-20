<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check, CircleHelp, GitFork, GripHorizontal, GripVertical, MessageCircle, Pencil, Plus, Presentation, Route, TriangleAlert } from '@lucide/vue';
import Flow from './Flow.vue';
import type { Board } from './board';
import type { Section } from './design';

const props = defineProps<{ board: Board; operator?: boolean; reviewing?: boolean; canOpenExample?: boolean }>();
const emit = defineEmits<{ topic: []; edit: [section: Section]; decide: []; example: []; resize: [percent: number] }>();
const groups = [
  { key: 'decisions', title: 'Agreed decisions', icon: Check, action: 'Record decision', empty: 'No decisions agreed yet' },
  { key: 'questions', title: 'Open questions', icon: CircleHelp, action: 'Add question', empty: 'No questions raised yet' },
  { key: 'risks', title: 'Risks', icon: TriangleAlert, action: 'Add risk', empty: 'No risks identified yet' },
] as const;

const proposal = ref<HTMLElement>();
const vertical = computed(() => props.board.layout === 'Split');
const minSize = 30;
const maxSize = 65;
let drag: { id: number; start: number; pixels: number; size: number } | undefined;

function resize(size: number) {
  emit('resize', Math.max(minSize, Math.min(maxSize, Math.round(size * 2) / 2)));
}
function startDrag(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || !proposal.value) return;
  const handle = event.currentTarget as HTMLElement;
  handle.setPointerCapture(event.pointerId);
  const rect = proposal.value.getBoundingClientRect();
  drag = { id: event.pointerId, start: vertical.value ? event.clientX : event.clientY,
    pixels: vertical.value ? rect.width : rect.height, size: props.board.proposalSize };
}
function moveDrag(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return;
  const delta = (vertical.value ? event.clientX : event.clientY) - drag.start;
  resize(drag.size + delta * drag.size / drag.pixels);
}
function resizeByKey(event: KeyboardEvent) {
  const size = props.board.proposalSize;
  if (event.key === (vertical.value ? 'ArrowLeft' : 'ArrowUp')) resize(size - 2);
  else if (event.key === (vertical.value ? 'ArrowRight' : 'ArrowDown')) resize(size + 2);
  else if (event.key === 'Home') resize(minSize);
  else if (event.key === 'End') resize(maxSize);
  else return;
  event.preventDefault();
}
</script>

<template>
  <section class="board" aria-label="Room board" :data-layout="board.layout" :style="{
    '--proposal-track': board.proposalSize + 'fr', '--notes-track': (100 - board.proposalSize) + 'fr',
    '--proposal-size': board.proposalSize
  }">
    <div ref="proposal" id="proposal" class="proposal">
      <div class="board-label">
        <h2><GitFork />{{ board.heading }}</h2>
        <span v-if="board.version">v{{ board.version }}</span>
        <button v-if="operator" :disabled="reviewing" class="text" @click="emit('edit', 'architecture')">
          <Pencil v-if="board.flow"/><Plus v-else/>{{ board.flow ? 'Edit flow' : 'Add flow' }}
        </button>
      </div>
      <Flow v-if="board.flow" :steps="board.flow" />
      <div v-else-if="board.proposal.length" class="proposal-text">
        <p v-for="(point, i) in board.proposal" :key="i">{{ point }}</p>
      </div>
      <div v-else class="board-start">
        <Route />
        <h3>What are we designing?</h3>
        <template v-if="operator">
          <button class="primary" :disabled="reviewing" @click="emit('edit', 'problem')"><Plus />Describe the problem</button>
          <button v-if="canOpenExample" class="text" @click="emit('example')"><Presentation />Open example board</button>
        </template>
      </div>
    </div>
    <div v-if="operator && board.layout !== 'Grid'" class="board-divider" role="separator" tabindex="0"
      aria-label="Resize proposal" aria-controls="proposal" :aria-orientation="vertical ? 'vertical' : 'horizontal'"
      :aria-valuemin="minSize" :aria-valuemax="maxSize" :aria-valuenow="board.proposalSize" :aria-valuetext="board.proposalSize + '%'"
      title="Drag or use the arrow keys to resize the proposal"
      @pointerdown="startDrag" @pointermove="moveDrag" @lostpointercapture="drag = undefined" @keydown="resizeByKey">
      <GripVertical v-if="vertical" /><GripHorizontal v-else />
    </div>
    <div class="board-notes">
      <section v-for="group in groups" :key="group.key" :class="'notes-' + group.key">
        <div class="board-label">
          <h2><component :is="group.icon" />{{ group.title }}</h2>
          <small>{{ board[group.key].length }}</small>
          <button v-if="operator" :disabled="reviewing" class="icon" :aria-label="group.action" :title="group.action"
            @click="group.key === 'decisions' ? emit('decide') : emit('edit', group.key)"><Plus /></button>
        </div>
        <p v-if="!board[group.key].length" class="unfilled">{{ group.empty }}</p>
        <ul v-else :aria-label="group.title" tabindex="0">
          <li v-for="(point, i) in board[group.key]" :key="i"><span :title="point">{{ point }}</span></li>
        </ul>
      </section>
    </div>
    <div class="discussing">
      <MessageCircle />
      <div>
        <strong>Discussing now</strong>
        <p>{{ board.topic || (operator ? 'Set the question for the room' : 'Open discussion') }}</p>
      </div>
      <button v-if="operator" class="icon" aria-label="Edit discussion topic" title="Edit discussion topic" @click="emit('topic')"><Pencil /></button>
    </div>
  </section>
</template>

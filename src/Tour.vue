<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { ArrowRight, Play } from '@lucide/vue';
import type { Session } from './session';

const props = defineProps<{ session: Session; live: boolean; playing: boolean }>();
const emit = defineEmits<{ exit: []; discuss: [] }>();
const steps = [
  ['board', 'Read the board', 'Billing has been offline for three days. The diagram, decisions and open questions give the room context.'],
  ['share', 'Open the projector', 'Choose Share live board, then come back here. The projector shows saved changes and keeps the transcript private.'],
  ['edit', 'Add a consumer', 'Choose Edit flow. Append “, Reporting” after CRM and save. Watch the diagram change.'],
  ['listen', 'Follow the discussion', 'Play two fictional lines in the transcript. Your microphone stays off throughout the tour.'],
  ['checkpoint', 'Catch up the room', 'Choose Sample checkpoint for a scripted response. In a real session you choose when to send text to Claude. Sources adds files, Linear or Notion.'],
  ['review', 'Review the proposal', 'Open the suggested change. Sources shows the words, code and ticket behind it. Apply it to make a new design version. Agreement is a separate step.'],
  ['decide', 'Record a decision', 'Use + beside Agreed decisions. Try “Keep events for seven days” and approve it on behalf of this fictional team.'],
  ['export', 'Take the design with you', 'Export saves the discussion and design as Markdown. The download in Design leaves out the transcript. Tour edits disappear on exit.'],
] as const;
const guide = ref<HTMLElement>();
const index = ref(0);
onMounted(() => guide.value?.focus());
watch(index, () => guide.value?.focus(), {flush: 'post'});
const step = computed(() => steps[index.value]!);
function advance() {
  if (step.value[0] === 'listen') return emit('discuss');
  if (step.value[0] === 'board' && props.live) index.value++;
  if (step.value[0] === 'checkpoint' && !props.session.reviews[0]?.suggestions) index.value++;
  if (index.value < steps.length - 1) index.value++;
  else emit('exit');
}
watch(() => props.live, live => { if (live && step.value[0] === 'share') advance(); });
watch(() => props.playing, playing => { if (!playing && step.value[0] === 'listen') index.value++; });
watch(() => props.session.design?.length, () => {
  if (step.value[0] === 'edit' || (step.value[0] === 'review' && typeof props.session.reviews[0]?.designResult === 'number')) advance();
});
watch(() => props.session.reviews.length, () => { if (step.value[0] === 'checkpoint') advance(); });
watch(() => props.session.decisions.length, () => { if (step.value[0] === 'decide') advance(); });
</script>

<template>
  <aside ref="guide" tabindex="-1" class="tour" aria-label="Guided tour" :data-step="playing ? 'playing' : step[0]">
    <div aria-live="polite" aria-atomic="true">
      <strong>Tour {{ index+1 }}/{{ steps.length }} · {{ step[1] }}</strong>
      <p v-if="playing">Watch Tom and Asha’s words appear in the transcript. Your microphone is off.</p>
      <p v-else>{{ step[2] }}</p>
    </div>
    <button v-if="step[0] !== 'export'" class="plain" @click="emit('exit')">Exit tour</button>
    <button :class="!playing && ['board','listen','export'].includes(step[0]) ? 'primary' : 'text'" @click="advance">
      <template v-if="playing">Show full transcript</template>
      <template v-else-if="step[0] === 'listen'"><Play />Play discussion</template>
      <template v-else-if="step[0] === 'export'">Finish tour</template>
      <template v-else>{{ step[0] === 'board' ? 'Next' : 'Skip step' }}<ArrowRight /></template>
    </button>
  </aside>
</template>

<style>
.tour { display: flex; align-items: center; gap: 12px; margin: 12px 0; padding: 12px 18px;
  border: 1px solid #ccc7fb; border-radius: 14px; background: var(--pale) }
.tour div { flex: 1 }
.tour strong { color: #3b328f }
.tour p { font-size: 14px; margin-top: 3px }
.tour + .columns { height: max(510px, 100dvh - 210px) }
#app:not(:has(dialog[open])) :is(
  .tour:is([data-step="board"], [data-step="listen"]) .primary,
  .bar:has(+ main [data-step="share"]) .dark,
  .bar:has(+ main [data-step="export"]) [aria-label="Export Markdown"],
  [data-step="edit"] + .columns .proposal .board-label button,
  [data-step="playing"] + .columns .desk,
  [data-step="checkpoint"] + .columns .desk-actions .primary:enabled,
  [data-step="review"] + .columns .review-link,
  [data-step="decide"] + .columns .notes-decisions button
),
[data-step="edit"] + .columns dialog[open][aria-labelledby="design-edit-title"]:not(:has(.branch .station:nth-child(3))) textarea,
[data-step="edit"] + .columns dialog[open]:has(.branch .station:nth-child(3)) .primary:enabled,
[data-step="review"] + .columns dialog[open][aria-labelledby="design-review-title"] .primary:enabled,
[data-step="decide"] + .columns dialog[open][aria-label="Record decision"]:has(.primary:disabled) textarea,
[data-step="decide"] + .columns dialog[open][aria-label="Record decision"] .primary:enabled {
  --tour-ring: 0 0 0 2px white, 0 0 0 5px #7467ed;
  box-shadow: var(--tour-ring);
  &:focus-visible { outline-color: var(--ink) }
  @media (prefers-reduced-motion: no-preference) {
    animation: tour-pulse 1.5s ease-out infinite;
  }
}
@keyframes tour-pulse {
  from { box-shadow: var(--tour-ring), 0 0 0 5px #6251e680 }
  80%, to { box-shadow: var(--tour-ring), 0 0 0 16px #6251e600 }
}
@media (max-width: 900px) { .tour + .columns { height: auto } }
@media (max-width: 620px) { .tour { flex-wrap: wrap; gap: 4px } .tour div { flex-basis: 100% } }
</style>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Check, Pencil, X } from '@lucide/vue';
import { applySuggestions, changedSource, dismissSuggestions, type Review, type Session } from './session';
import { designItems, maxItemLength, sections, stale, type Suggestion } from './design';
import Sources from './Sources.vue';
import References from './References.vue';
import Flow from './Flow.vue';
import { flowSteps } from './board';

const props = defineProps<{ session: Session; review: Review }>();
const emit = defineEmits<{ close: []; applied: [] }>();
const dialog = ref<HTMLDialogElement>();
const vFocus = { mounted: (el: HTMLTextAreaElement) => el.focus() };
const editing = ref<Suggestion>();
const discarding = ref(false);
const error = ref('');
const items = computed(() => designItems(props.session));
const changes = computed(() => props.review.suggestions ?? []);
const diagrams = computed(() => changes.value.map(c => c.section === 'architecture' && flowSteps(c.text)));
const selected = computed(() => changes.value.filter(c => c.selected).length);
function conflict(change: Suggestion) {
  if (changedSource(props.session, props.review, change)) return 'Transcript corrected since this checkpoint.';
  if (stale(change, items.value)) return 'Item changed since this checkpoint.';
  return '';
}
onMounted(() => {
  for (const change of changes.value) if (conflict(change)) change.selected = false;
  dialog.value!.showModal();
});
function apply() {
  error.value = applySuggestions(props.session, props.review) ?? '';
  if (!error.value) {
    dialog.value?.close();
    emit('applied');
  }
}
function discard() {
  dismissSuggestions(props.review);
  dialog.value?.close();
}
</script>

<template>
  <dialog ref="dialog" class="design-modal" aria-labelledby="design-review-title" @close="emit('close')">
    <div class="row">
      <h2 id="design-review-title">Review design changes</h2>
      <button class="icon" aria-label="Close review" @click="dialog?.close()"><X /></button>
    </div>
    <p>{{ review.action }} · {{ new Date(review.time).toLocaleTimeString() }}. Select the changes to keep. Decisions stay separate.</p>
    <div class="change-list" @input="error = ''">
      <section v-for="(change, index) in changes" :key="index" class="change" :class="{ excluded: !change.selected }">
        <div class="row">
          <label class="check">
            <input type="checkbox" v-model="change.selected" :disabled="!!conflict(change)" />
            {{ sections[change.section] }}
            <small>{{ change.remove ? 'Remove' : change.before ? 'Revise' : 'Add' }}</small>
            <span class="sr-only">change {{ index + 1 }}</span>
          </label>
          <button v-if="!change.remove && !conflict(change)" class="plain edit-change"
            :aria-label="(editing === change ? 'Done editing ' : 'Edit ') + sections[change.section] + ' change ' + (index+1)"
            @click="editing = editing === change ? undefined : change">
            <template v-if="editing === change"><Check /> Done</template>
            <template v-else><Pencil /> Edit</template>
          </button>
        </div>
        <p v-if="conflict(change)" class="conflict">{{ conflict(change) }} Request a new checkpoint to revisit it.</p>
        <del v-if="change.before">{{ change.before.text }}</del>
        <textarea v-if="editing === change" v-focus v-model="change.text" :aria-label="sections[change.section] + ' change'"
          :maxlength="maxItemLength" rows="3" @input="change.selected = true" />
        <ins v-else-if="!change.remove">{{ change.text }}</ins>
        <Flow v-if="diagrams[index] && change.selected" :steps="diagrams[index]" />
        <Sources :session :lines="change.sources" />
        <References :references="change.references" />
      </section>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="discarding" class="row">
      <strong>Discard all suggestions?</strong>
      <button class="plain" @click="discarding = false">Go back</button>
      <button class="danger" @click="discard">Discard all</button>
    </div>
    <template v-else>
      <small>Applying changes dismisses unchecked suggestions. Close to review later.</small>
      <div class="row">
        <button class="plain" @click="discarding = true">Discard all</button>
        <button class="primary" :disabled="!selected" @click="apply">
          <Check />Apply {{ selected }} {{ selected === 1 ? 'change' : 'changes' }}
        </button>
      </div>
    </template>
  </dialog>
</template>

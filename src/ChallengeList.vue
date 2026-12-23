<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { Check, MessageSquare, Plus, X } from '@lucide/vue';
import { addChallenge, challengePrompt, headline, stateFor, type Challenge, type Destination } from './challenge';
import { maxItemLength, sections } from './design';
import type { Review, Session } from './session';
import Markdown from './Markdown.vue';
import Sources from './Sources.vue';

const props = defineProps<{ review: Review; session: Session }>();
const emit = defineEmits<{ explore: [prompt: string] }>();
// Older answers are one Markdown document. Let the operator choose the excerpt.
const items = computed((): Challenge[] => props.review.challenges ?? [{ risk: props.review.text, question: '', test: '' }]);
const destinations = ['risks', 'questions'] as const;
const editing = ref(0);
const destination = ref<Destination>('risks');
const text = ref('');
const error = ref('');
const dialog = ref<HTMLDialogElement>();
const entry = ref<HTMLTextAreaElement>();

function edit(index: number, section: Destination) {
  const item = items.value[index]!;
  editing.value = index;
  destination.value = section;
  text.value = section === 'risks' || !item.question ? item.risk : item.question;
  error.value = '';
  dialog.value?.showModal();
  entry.value?.focus();
}

function save() {
  error.value = addChallenge(props.session, props.review, editing.value, destination.value, text.value) ?? '';
  if (!error.value) dialog.value?.close();
}

async function dismiss(index: number, button: EventTarget | null) {
  const state = stateFor(props.review, index);
  state.dismissed = !state.dismissed;
  const card = (button as HTMLElement).closest('article');
  await nextTick();
  card?.querySelector<HTMLButtonElement>('.dismiss')?.focus();
}
</script>

<template>
  <article v-for="(item, i) in items" :key="i" class="challenge" :class="{ ranked: review.challenges && !review.challengeState?.[i]?.dismissed }" :aria-label="'Challenge ' + (i+1)">
    <div v-if="review.challengeState?.[i]?.dismissed" class="row">
      <small>Challenge {{ i+1 }} dismissed</small>
      <button class="text dismiss" @click="dismiss(i, $event.currentTarget)">Undo dismissal</button>
    </div>
    <template v-else>
      <template v-if="review.challenges">
        <h3><span>{{ i+1 }}</span>{{ headline(item).title }}</h3>
        <p v-if="headline(item).detail">{{ headline(item).detail }}</p>
        <p class="ask"><strong>Question</strong> {{ item.question }}</p>
        <p class="ask"><strong>Test</strong> {{ item.test }}</p>
        <Sources :session :references="item.references" />
      </template>
      <Markdown v-else :text="review.text" />
      <div class="destinations">
        <template v-for="key in destinations" :key="key">
          <small v-if="review.challenges && review.challengeState?.[i]?.[key]" role="status">
            <Check />{{ sections[key] }} · v{{ review.challengeState[i]?.[key] }}
          </small>
          <button v-else @click="edit(i, key)"><Plus />Add to {{ sections[key].toLowerCase() }}</button>
        </template>
      </div>
      <div class="row">
        <button class="text" @click="emit('explore', challengePrompt(item))"><MessageSquare />Explore further</button>
        <button class="plain dismiss" @click="dismiss(i, $event.currentTarget)">Dismiss</button>
      </div>
    </template>
  </article>
  <dialog ref="dialog" aria-labelledby="challenge-title">
    <form @submit.prevent="save">
      <div class="row">
        <h2 id="challenge-title">Add to {{ sections[destination].toLowerCase() }}</h2>
        <button type="button" class="icon" aria-label="Close editor" @click="dialog?.close()"><X /></button>
      </div>
      <p v-if="!review.challenges">This older reply was saved as one piece of text. Keep just the point you want to add.</p>
      <label>{{ destination === 'risks' ? 'Risk' : 'Open question' }}
        <textarea ref="entry" v-model="text" rows="4" :maxlength="maxItemLength" required @input="error = ''" />
      </label>
      <p>This updates the working design and any live board. The original response stays in History.</p>
      <p v-if="text.length > maxItemLength" role="alert">Shorten the text to {{ maxItemLength }} characters or fewer.</p>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <div class="row">
        <button type="button" class="plain" @click="dialog?.close()">Cancel</button>
        <button class="primary" :disabled="!text.trim() || text.length > maxItemLength"><Check />Add to design</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.challenge { border-block-start: 1px solid var(--line); padding: 15px 0 8px; margin-top: 10px }
.ranked { position: relative; padding-left: 35px }
.challenge h3 { font-size: 16px; letter-spacing: -.2px; line-height: 24px }
.challenge h3 span { position: absolute; left: 0; width: 24px; background: var(--pale); color: var(--purple); border-radius: 50%; font-size: 13px; text-align: center }
.challenge p { margin-top: 8px }
.challenge h3 + p { margin-top: 4px }
.ask { color: #48516a; font-size: 14px }
.ask strong { color: var(--ink); margin-right: 4px }
.challenge button { min-height: 34px; font-size: 13px; gap: 5px; padding: 6px 8px }
.challenge svg { width: 15px; height: 15px }
.destinations { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px }
.destinations button { border-color: #d9ddea }
.destinations small { display: flex; align-items: center; gap: 4px; color: #136653; font-weight: 550; padding: 5px }
.challenge .dismiss { margin-right: -8px }
</style>

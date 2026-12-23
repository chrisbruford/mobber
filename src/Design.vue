<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { Check, ChevronRight, CircleCheck, Download, History, MonitorUp, Pencil, Plus, Trash2, X } from '@lucide/vue';
import { designItems, designMarkdown, maxItemLength, restoreDesign, saveItem, sectionKeys, sections, type Item, type Section } from './design';
import { type Review, type Session } from './session';
import Sources from './Sources.vue';
import References from './References.vue';
import Flow from './Flow.vue';
import { flowSteps } from './board';

const props = defineProps<{ session: Session }>();
const emit = defineEmits<{ review: [review: Review]; project: [text: string]; decide: []; download: [] }>();
const items = computed(() => designItems(props.session));
const topics = computed(() => items.value.length
  ? sectionKeys.filter(key => items.value.some(item => item.section === key)) : sectionKeys);
const pending = computed(() => props.session.reviews.filter(r => r.suggestions?.length));
const versions = computed(() => props.session.design ?? []);
const editing = ref<Item>();
const editor = ref<HTMLDialogElement>();
const entry = ref<HTMLTextAreaElement>();
const category = ref<Section>('problem');
const text = ref('');
const preview = computed(() => category.value === 'architecture' && flowSteps(text.value));
const error = ref('');
const removing = ref(false);
const log = ref<HTMLDialogElement>();
const restoring = ref<number>();
const notice = ref('');

function edit(section: Section, item?: Item) {
  category.value = section;
  editing.value = item;
  text.value = item?.text ?? '';
  error.value = '';
  removing.value = false;
  editor.value?.showModal();
  void nextTick(() => entry.value?.focus());
}
defineExpose({ edit });
function save() {
  if (!removing.value && !text.value.trim()) return;
  error.value = saveItem(props.session, category.value, removing.value ? '' : text.value, editing.value) ?? '';
  if (error.value) return;
  notice.value = removing.value ? 'Item removed' : editing.value ? 'Changes saved' : 'Item added';
  editor.value?.close();
}
function restore(version: number) {
  restoreDesign(props.session, version);
  restoring.value = undefined;
  log.value?.close();
  notice.value = 'Restored v' + version;
}
</script>

<template>
  <div class="stack document">
    <div class="row">
      <h2>Design document</h2>
      <span class="spacer"></span>
      <button v-if="versions.length" class="plain version" aria-label="Design version history"
        @click="restoring = undefined; log?.showModal()"><History />Version {{ versions.length }}</button>
      <button class="icon" title="Export design only" aria-label="Export design only"
        :disabled="!items.length && !session.decisions.length" @click="emit('download')"><Download /></button>
    </div>
    <div class="result">
      <button v-for="review in pending" :key="review.time" class="review-link" @click="emit('review', review)">
        <span>Review {{ review.suggestions!.length }} proposed {{ review.suggestions!.length === 1 ? 'change' : 'changes' }}
          <small>{{ review.action }} · {{ new Date(review.time).toLocaleTimeString() }}</small>
        </span>
        <ChevronRight />
      </button>
      <p v-if="!items.length" class="hint">Add what you know, or send a checkpoint for Claude to suggest updates. You choose what goes into the document.</p>
      <section v-for="key in topics" :key="key" class="topic">
        <div class="row">
          <h3>{{ sections[key] }}</h3>
          <button class="icon" :aria-label="'Add to ' + sections[key]" @click="edit(key)"><Plus /></button>
        </div>
        <div v-for="item in items.filter(i => i.section === key)" :key="item.id" class="entry">
          <div>
            <p>{{ item.text }}</p>
            <Sources :session :lines="item.sources" />
            <References :references="item.references" />
          </div>
          <button class="icon" :aria-label="'Edit ' + sections[key] + ' · ' + item.text.slice(0, 45)"
            @click="edit(key, item)"><Pencil /></button>
        </div>
      </section>
      <section class="topic decisions">
        <div class="row">
          <h3><CircleCheck />Approved decisions</h3>
          <button class="icon" aria-label="Record decision" @click="emit('decide')"><Plus /></button>
        </div>
        <p v-if="!session.decisions.length" class="hint">Only decisions you explicitly approve appear here.</p>
        <p v-for="(decision, i) in session.decisions" :key="i">{{ decision }}</p>
      </section>
    </div>
    <div class="row document-controls">
      <span class="sr-only" role="status">{{ notice }} · v{{ versions.length }}</span>
      <button class="plain" :disabled="!items.length && !session.decisions.length" @click="emit('project', designMarkdown(session))">
        <MonitorUp />Show on projector
      </button>
      <button class="primary" @click="edit(items.length ? 'requirements' : 'problem')"><Plus />Add item</button>
    </div>

    <dialog ref="editor" aria-labelledby="design-edit-title">
      <div class="row">
        <h2 id="design-edit-title">{{ removing ? 'Remove this item?' : editing ? 'Edit design item' : 'Add design item' }}</h2>
        <button class="icon" aria-label="Close editor" @click="editor?.close()"><X /></button>
      </div>
      <form @submit.prevent="save" @input="error = ''">
        <template v-if="!removing">
          <label>Section
            <select v-model="category">
              <option v-for="key in sectionKeys" :key="key" :value="key">{{ sections[key] }}</option>
            </select>
          </label>
          <label>Design item<textarea ref="entry" :rows="category === 'architecture' ? 2 : 4" v-model="text" :maxlength="maxItemLength" required /></label>
          <Flow v-if="preview" :steps="preview" />
          <p v-else-if="category === 'architecture'">
            <strong v-if="/→|-&gt;/.test(text)">This will appear as text. </strong>
            Draw up to four steps with arrows and up to three destinations separated by commas.
            Try <strong>Account service -&gt; Event bus -&gt; Billing, CRM</strong>.
          </p>
          <Sources v-if="editing" :session :lines="editing.sources" />
        </template>
        <p v-else>{{ editing?.text }}</p>
        <p v-if="error" role="alert">{{ error }}</p>
        <div class="row">
          <button v-if="removing" type="button" class="plain" @click="removing = false">Go back</button>
          <button v-else-if="editing" type="button" class="plain" @click="removing = true; error = ''"><Trash2 />Remove</button>
          <button v-else type="button" class="plain" @click="editor?.close()">Cancel</button>
          <button v-if="removing" type="submit" class="danger">Remove item</button>
          <button v-else class="primary" type="submit" :disabled="!text.trim()"><Check />{{ editing ? 'Save changes' : 'Add item' }}</button>
        </div>
      </form>
    </dialog>

    <dialog ref="log" class="design-modal" aria-labelledby="design-log-title">
      <div class="row">
        <h2 id="design-log-title">Design history</h2>
        <button class="icon" aria-label="Close history" @click="log?.close()"><X /></button>
      </div>
      <p>Restoring creates a new version. Approved decisions stay in the decision log.</p>
      <div class="change-list">
        <section v-for="(revision, i) in [...versions].reverse()" :key="versions.length-i" class="change">
          <div class="row">
            <strong>v{{ versions.length-i }} · {{ revision.label }}</strong>
            <small>{{ new Date(revision.time).toLocaleString() }}</small>
          </div>
          <div v-for="(change, index) in revision.changes" :key="index" class="revision">
            <small v-if="change.before && change.after && change.before.section !== change.after.section">
              {{ sections[change.before.section] }} → {{ sections[change.after.section] }}
            </small>
            <small v-else>{{ sections[(change.after ?? change.before)!.section] }}</small>
            <del v-if="change.before">{{ change.before.text }}</del>
            <ins v-if="change.after">{{ change.after.text }}</ins>
          </div>
          <button v-if="i" class="text" @click="restoring = versions.length-i">Restore v{{ versions.length-i }}</button>
        </section>
        <button class="text" @click="restoring = 0">Restore empty document</button>
      </div>
      <div v-if="restoring !== undefined" class="row">
        <strong>{{ restoring ? 'Restore v' + restoring + '?' : 'Restore the empty design?' }}</strong>
        <button class="plain" @click="restoring = undefined">Cancel</button>
        <button class="primary" @click="restore(restoring)">Restore version</button>
      </div>
    </dialog>
  </div>
</template>

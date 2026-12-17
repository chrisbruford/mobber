<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowLeft, Check, CircleCheck, ClipboardList, CodeXml, FilePenLine, History, ListFilter, MonitorUp, Plus, ScanSearch, Send, Square, X } from '@lucide/vue';
import { actions, prepare, type Action, type Review, type Session, type Slide } from './session';
import Markdown from './Markdown.vue';

const props = defineProps<{ session: Session }>();
const emit = defineEmits<{ busy: [value: boolean]; show: [slide: Slide] }>();
const tools = [
  { label: 'Summarise', icon: ListFilter, info: 'Key ideas and open questions' },
  { label: 'Challenge', icon: ScanSearch, info: 'Risks and hidden assumptions' },
  { label: 'Prototype', icon: CodeXml, info: 'A small, testable code example' },
  { label: 'Draft ADR', icon: FilePenLine, info: 'An architecture decision record' },
] as const;
const mode = ref<'new' | 'history' | 'decisions' | 'review'>('new');
const action = ref<Action>('Summarise');
const focus = ref('');
const fresh = ref(false);
const review = ref<Review>();
const error = ref('');
const running = ref(false);
const decision = ref('');
const dialog = ref<HTMLDialogElement>();
const preview = ref<HTMLDialogElement>();
const request = computed(() => prepare(props.session, action.value, focus.value, fresh.value));
let controller: AbortController;

async function run() {
  const s = props.session;
  const { prompt, session, sent } = request.value;
  if (running.value) return;
  running.value = true;
  emit('busy', true);
  error.value = '';
  mode.value = 'review';
  review.value = { action: action.value, focus: focus.value.trim(), text: '', time: Date.now() };
  controller = new AbortController();
  try {
    const response = await fetch('/checkpoint', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mobber': '1' },
      body: JSON.stringify({ prompt, session }), signal: controller.signal,
    });
    if (!response.ok) throw Error((await response.json()).error);
    let tail = '';
    for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
      const lines = (tail + chunk).split('\n');
      tail = lines.pop()!;
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.error) throw Error(event.error);
        if (event.delta) review.value.text += event.delta;
        if (event.text && event.session) {
          review.value.text = event.text;
          s.claude = event.session;
          sent.forEach((text, i) => { s.turns[i]!.sent = text; });
          s.reviews.unshift(review.value);
          focus.value = '';
          fresh.value = false;
          return;
        }
      }
    }
    throw Error('Connection lost. Your transcript is still here.');
  } catch (e) {
    error.value = controller.signal.aborted ? 'Checkpoint stopped.' : (e as Error).message;
    mode.value = 'new';
  } finally {
    running.value = false;
    emit('busy', false);
  }
}

function approve() {
  if (!decision.value.trim()) return;
  props.session.decisions.unshift(decision.value.trim());
  decision.value = '';
  dialog.value?.close();
  mode.value = 'decisions';
}
function project(heading: string, text: string, approved = false) {
  emit('show', { heading, text, approved, title: props.session.title });
}
</script>

<template>
  <section class="panel desk" aria-label="Design checkpoints">
    <nav aria-label="Design workspace">
      <button :disabled="running" :aria-pressed="mode === 'new' || mode === 'review'" @click="mode='new'"><ClipboardList />Checkpoint</button>
      <button :disabled="running" :aria-pressed="mode === 'history'" @click="mode='history'"><History />History <small v-if="session.reviews.length">{{ session.reviews.length }}</small></button>
      <button :disabled="running" :aria-pressed="mode === 'decisions'" @click="mode='decisions'"><CircleCheck />Decisions <small v-if="session.decisions.length">{{ session.decisions.length }}</small></button>
    </nav>
    <form v-if="mode === 'new'" class="task" @submit.prevent="run">
      <h2>What should Claude do?</h2>
      <div class="actions">
        <button v-for="tool in tools" :key="tool.label" type="button" :aria-pressed="action === tool.label" @click="action = tool.label">
          <component :is="tool.icon" />
          <span><strong>{{ tool.label }}</strong><small>{{ tool.info }}</small></span>
          <Check v-if="action === tool.label" class="tick" />
        </button>
      </div>
      <label>Focus <small>Optional</small>
        <textarea v-model="focus" rows="3" placeholder="What would you like the team to explore?"></textarea>
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
      <label v-if="session.claude && error" class="check"><input type="checkbox" v-model="fresh">Start a fresh Claude conversation with all entries</label>
      <div class="spacer"></div>
      <div class="row metadata">
        <span>{{ request.session ? 'Continue with Claude' : 'New Claude conversation' }}</span>
        <button type="button" class="text" @click="preview?.showModal()">Preview text ({{ request.count }})</button>
      </div>
      <button class="primary send" :disabled="!session.turns.length && !focus.trim() && !session.decisions.length"><Send />Send to Claude</button>
    </form>
    <div v-else-if="mode === 'review' && review" class="stack">
      <div class="row">
        <h2>{{ review.action }}</h2>
        <button v-if="running" class="plain" @click="controller.abort()"><Square />Stop</button>
        <button v-else class="text" @click="mode='new'"><ArrowLeft />New checkpoint</button>
      </div>
      <div class="result">
        <p v-if="review.focus">{{ review.focus }}</p>
        <p v-if="running" role="status">Claude is responding…</p>
        <Markdown :text="review.text" />
      </div>
      <div class="row" v-if="!running">
        <button class="plain" @click="dialog?.showModal()"><Plus />Record decision</button>
        <button class="primary" @click="project(review.action, review.text)"><MonitorUp />Show on projector</button>
      </div>
    </div>
    <div v-else-if="mode === 'history'" class="stack">
      <h2>Past checkpoints</h2>
      <p v-if="!session.reviews.length">Your completed checkpoints will appear here.</p>
      <div class="result">
        <button v-for="r in session.reviews" :key="r.time" class="list-row" @click="review = r; mode='review'">
          <strong>{{ r.action }}</strong><span>{{ r.focus || r.text.slice(0,70) }}</span>
          <time>{{ new Date(r.time).toLocaleTimeString() }}</time>
        </button>
      </div>
    </div>
    <div v-else class="stack">
      <h2>Approved decisions</h2>
      <p v-if="!session.decisions.length">Record what the team agrees. Claude can propose decisions, but only you can approve them.</p>
      <button class="primary" @click="dialog?.showModal()"><Plus />Record decision</button>
      <div class="result">
        <div v-for="(item,i) in session.decisions" :key="i" class="approval">
          <CircleCheck /><p>{{ item }}</p>
          <button class="icon" title="Show on projector" aria-label="Show on projector" @click="project('Decision', item, true)"><MonitorUp /></button>
        </div>
      </div>
    </div>
  </section>
  <dialog ref="dialog" aria-label="Record decision">
    <form @submit.prevent="approve">
      <div class="row"><h2>Record decision</h2><button class="icon" type="button" aria-label="Close" @click="dialog?.close()"><X /></button></div>
      <label>What did the team agree?<textarea v-model="decision" rows="5" required></textarea></label>
      <button class="primary" :disabled="!decision.trim()"><Check />Approve decision</button>
    </form>
  </dialog>
  <dialog ref="preview" aria-label="Checkpoint preview">
    <div class="row"><h2>Text for Claude</h2><button aria-label="Close" class="icon" @click="preview?.close()"><X /></button></div>
    <p>Claude Code saves the conversation on this Mac. Each checkpoint sends text to Anthropic using your signed-in account.</p>
    <pre>{{ request.prompt }}</pre>
  </dialog>
</template>

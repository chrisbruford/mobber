<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { AudioLines, Check, ChevronRight, CircleCheck, ClipboardList, CodeXml, FilePenLine, FileText, History, ListFilter, MessageSquare, MonitorUp, Plus, ScanSearch, Send, Square, X } from '@lucide/vue';
import { actions, finishReview, prepare, type Action, type Context, type Review, type Session, type Slide } from './session';
import Design from './Design.vue';
import Transcript from './Transcript.vue';
import { flowSteps, type Capture } from './board';
import { designItems, type Section } from './design';
import DesignReview from './DesignReview.vue';
import Markdown from './Markdown.vue';

const props = defineProps<{ session: Session }>();
const emit = defineEmits<{ busy: [value: boolean]; audioBusy: [value: boolean]; capture: [value: Capture]; show: [slide: Slide]; download: [] }>();
const tools = [
  { label: 'Summarise', icon: ListFilter, info: 'Key ideas and open questions' },
  { label: 'Challenge', icon: ScanSearch, info: 'Risks and hidden assumptions' },
  { label: 'Prototype', icon: CodeXml, info: 'A small, testable code example' },
  { label: 'Draft ADR', icon: FilePenLine, info: 'An architecture decision record' },
] as const;
const mode = ref<'transcript' | 'new' | 'history' | 'decisions' | 'review' | 'design'>('transcript');
const design = ref<InstanceType<typeof Design>>();
const question = ref<HTMLTextAreaElement>();
const proposed = ref<Review>();
const changeCount = computed(() => props.session.reviews.reduce((sum, r) => sum + (r.suggestions?.length ?? 0), 0));
const action = ref<Action>('Checkpoint');
const drafts = ref({ checkpoint: '', question: '' });
const draft = computed(() => action.value === 'Checkpoint' ? 'checkpoint' : 'question');
const focus = computed({
  get: () => drafts.value[draft.value],
  set: text => { drafts.value[draft.value] = text; },
});
const context = ref<Context>('continue');
const review = ref<Review>();
const error = ref('');
const running = ref(false);
const decision = ref('');
const dialog = ref<HTMLDialogElement>();
const designTab = ref<HTMLButtonElement>();
const preview = ref<HTMLDialogElement>();
const request = computed(() => prepare(props.session, action.value, focus.value, context.value));
let controller: AbortController;

function compose(task: 'Checkpoint' | 'Ask Claude') {
  action.value = task;
  mode.value = 'new';
  error.value = '';
  void nextTick(() => question.value?.focus());
}

function editItem(section: Section) {
  mode.value = 'design';
  const flow = section === 'architecture'
    ? designItems(props.session).findLast(i => i.section === section && flowSteps(i.text)) : undefined;
  void nextTick(() => design.value?.edit(section, flow));
}
defineExpose({ editItem, recordDecision: () => dialog.value?.showModal() });

async function run() {
  const s = props.session;
  const snapshot = request.value;
  const { prompt, session } = snapshot;
  if (running.value || (action.value === 'Ask Claude' && !focus.value.trim())) return;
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
          finishReview(s, review.value, snapshot, event.changes);
          focus.value = '';
          context.value = 'continue';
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
function showDesign() {
  mode.value = 'design';
  void nextTick(() => designTab.value?.focus());
}
</script>

<template>
  <section class="panel desk" aria-label="Design checkpoints">
    <Transcript :session :expanded="mode === 'transcript'" @busy="emit('audioBusy', $event)" @capture="emit('capture', $event)">
      <nav aria-label="Design workspace">
        <button :disabled="running" :aria-pressed="mode === 'transcript'" @click="mode='transcript'"><AudioLines />Transcript</button>
        <button ref="designTab" :disabled="running" :aria-pressed="mode === 'design'" @click="mode='design'"><FileText />Design
          <small v-if="changeCount" class="count" :aria-label="changeCount + ' pending changes'">{{ changeCount }}</small>
        </button>
        <button :disabled="running" :aria-pressed="mode === 'decisions'" @click="mode='decisions'"><CircleCheck />Decisions <small v-if="session.decisions.length">{{ session.decisions.length }}</small></button>
        <button :disabled="running" :aria-pressed="mode === 'history'" @click="mode='history'"><History />History <small v-if="session.reviews.length">{{ session.reviews.length }}</small></button>
      </nav>
    </Transcript>
    <form v-if="mode === 'new'" class="task" @submit.prevent="run">
      <div class="task-content">
        <div class="row">
          <h2>{{ action === 'Checkpoint' ? 'Catch up the room' : 'Ask Claude' }}</h2>
          <button class="icon" type="button" aria-label="Close request" @click="mode = 'transcript'"><X /></button>
        </div>
        <p v-if="action === 'Checkpoint'">Claude will review what changed, flag contradictions and suggest updates to the design. You choose what to keep.</p>
        <div v-else class="actions">
          <button v-for="tool in tools" :key="tool.label" type="button" :aria-pressed="action === tool.label"
            :title="tool.info" @click="action = action === tool.label ? 'Ask Claude' : tool.label">
            <component :is="tool.icon" />{{ tool.label }}
          </button>
        </div>
        <label>{{ action === 'Ask Claude' ? 'Question' : 'Focus' }} <small v-if="action !== 'Ask Claude'">Optional</small>
          <textarea ref="question" v-model="focus" rows="3" :placeholder="action === 'Checkpoint' ? 'Anything to pay particular attention to?' : 'How would replay work after a three-day outage?'" />
        </label>
        <small>Includes the current design, topic, decisions and {{ request.count }} transcript {{ request.count === 1 ? 'line' : 'lines' }}.</small>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="row metadata">
        <select v-if="session.claude" v-model="context" aria-label="Claude conversation context">
          <option value="continue">Continue with Claude</option>
          <option v-if="session.design?.length" value="design">New · Design + new or edited lines</option>
          <option value="all">New · Full transcript</option>
        </select>
        <span v-else>New conversation</span>
        <button type="button" class="text" @click="preview?.showModal()">Preview text ({{ request.count }})</button>
      </div>
      <button class="primary send" :disabled="!focus.trim() && (action === 'Ask Claude' || (!session.turns.length && !session.topic && !session.decisions.length && !request.items.length))"><Send />Send to Claude</button>
    </form>
    <Design ref="design" v-else-if="mode === 'design'" :session @review="proposed = $event"
      @project="project('Working design', $event)" @decide="dialog?.showModal()" @download="emit('download')" />
    <div v-else-if="mode === 'review' && review" class="stack">
      <div class="row">
        <h2>{{ review.action }}</h2>
        <button v-if="running" class="plain" @click="controller.abort()"><Square />Stop</button>
        <button v-else class="icon" aria-label="Close response" @click="mode='transcript'"><X /></button>
      </div>
      <div class="result">
        <p v-if="review.focus">{{ review.focus }}</p>
        <p v-if="running" role="status">Claude is responding…</p>
        <Markdown :text="review.text" />
        <p v-if="review.designResult === 'invalid'" role="alert">Couldn't verify the proposed changes. Your design is unchanged.</p>
        <small v-else-if="review.designResult === 'unchanged'">Claude suggested no design changes.</small>
        <small v-else-if="review.designResult === 'discarded'">Design changes discarded.</small>
        <small v-else-if="review.designResult">Applied in design version {{ review.designResult }}.</small>
      </div>
      <button v-if="review.suggestions?.length" class="review-link" @click="proposed = review">
        <FileText />Review {{ review.suggestions.length }} design {{ review.suggestions.length === 1 ? 'change' : 'changes' }}
        <span class="spacer"></span><ChevronRight />
      </button>
      <div class="row" v-if="!running">
        <button class="plain" @click="dialog?.showModal()"><Plus />Record decision</button>
        <button class="primary" @click="project(review.action, review.text)"><MonitorUp />Show on projector</button>
      </div>
    </div>
    <div v-else-if="mode === 'history'" class="stack">
      <h2>Session history</h2>
      <p v-if="!session.reviews.length">Your checkpoints and questions will appear here.</p>
      <div class="result">
        <button v-for="r in session.reviews" :key="r.time" class="list-row" @click="review = r; mode='review'">
          <strong>{{ r.action }}</strong><span>{{ r.focus || r.text.slice(0,70) }}</span>
          <small v-if="r.suggestions?.length" class="count">{{ r.suggestions.length }}</small>
          <time>{{ new Date(r.time).toLocaleTimeString() }}</time>
        </button>
      </div>
    </div>
    <div v-else-if="mode === 'decisions'" class="stack">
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
    <div v-if="mode !== 'new' && !running" class="desk-actions">
      <button class="primary" @click="compose('Checkpoint')"><ClipboardList />Checkpoint</button>
      <button class="plain" @click="compose('Ask Claude')"><MessageSquare />Ask Claude</button>
    </div>
  </section>
  <DesignReview v-if="proposed" :session :review="proposed" @close="proposed = undefined" @applied="showDesign" />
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
    <p>Includes {{ session.design?.length ? 'design v' + session.design.length + ', ' : '' }}approved decisions and
      {{ request.count }} transcript {{ request.count === 1 ? 'line' : 'lines' }}. Pending suggestions stay out of the document.</p>
    <pre>{{ request.prompt }}</pre>
  </dialog>
</template>

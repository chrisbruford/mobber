<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { AudioLines, BookOpen, Check, ChevronRight, CircleCheck, ClipboardList, CodeXml, FilePenLine, FileText, History, ListFilter, MessageSquare, MonitorUp, Plus, ScanSearch, Send, Square, X } from '@lucide/vue';
import { modelName } from './models';
import { claudeDefaultLabel, models } from './useModels';
import { actions, finishReview, prepare, type Action, type Context, type Review, type Session, type Slide, type Turn } from './session';
import Design from './Design.vue';
import Transcript from './Transcript.vue';
import { flowSteps, type Capture } from './board';
import { designItems, type Section } from './design';
import DesignReview from './DesignReview.vue';
import Markdown from './Markdown.vue';
import ChallengeList from './ChallengeList.vue';
import { reviewText } from './challenge';
import Sources from './Sources.vue';
import { linkedTo } from './useLinked';
import type { Reference } from './linked';

const props = defineProps<{ session: Session; saveFailed: boolean; tour: boolean; speechReady: boolean }>();
const emit = defineEmits<{ busy: [value: boolean]; audioBusy: [value: boolean]; capture: [value: Capture]; show: [slide: Slide]; download: []; setup: []; sources: [] }>();
const tools = [
  { label: 'Summarise', icon: ListFilter, info: 'Key ideas and open questions' },
  { label: 'Challenge', icon: ScanSearch, info: 'Risks and hidden assumptions' },
  { label: 'Prototype', icon: CodeXml, info: 'A small, testable code example' },
  { label: 'Draft ADR', icon: FilePenLine, info: 'An architecture decision record' },
] as const;
const briefing = { label: 'Briefing', icon: BookOpen, info: 'What the sources say, before you start' } as const;
const linked = computed(() => props.tour ? [] : linkedTo(props.session));
const deep = ref(false);
const mode = ref<'transcript' | 'new' | 'history' | 'decisions' | 'review' | 'design'>('transcript');
const design = ref<InstanceType<typeof Design>>();
const question = ref<HTMLTextAreaElement>();
const proposed = ref<Review>();
const changeCount = computed(() => props.session.reviews.reduce((sum, r) => sum + (r.suggestions?.length ?? 0), 0));
const action = ref<Action>('Checkpoint');
const modelKey = computed(() => action.value === 'Checkpoint' ? 'checkpointModel' : 'askModel');
const selectedModel = computed({
  get:() => props.session[modelKey.value],
  set:value => { props.session[modelKey.value] = value; },
});
const missingModel = computed(() => selectedModel.value !== undefined && !models.claude?.includes(selectedModel.value));
const drafts = ref({ checkpoint: '', question: '', followUp: '' });
const parentReview = ref<Review>();
const draft = computed(() => parentReview.value ? 'followUp' : action.value === 'Checkpoint' ? 'checkpoint' : 'question');
const focus = computed({
  get: () => drafts.value[draft.value],
  set: text => { drafts.value[draft.value] = text; },
});
const context = ref<Context>('continue');
const advanced = ref<HTMLDialogElement>();
const contextLabel = computed(() => !props.session.claude ? 'New conversation' : {
  continue: 'Continuing this conversation',
  design: 'Fresh start with the design',
  all: 'Fresh start with the full transcript',
}[context.value]);
const review = ref<Review>();
const slide = computed(() => review.value ? reviewText(review.value, true) : '');
const fromHistory = ref(false);
const closed = ref<Review>();
const error = ref('');
const running = ref(false);
const decision = ref('');
const dialog = ref<HTMLDialogElement>();
const designTab = ref<HTMLButtonElement>();
const preview = ref<HTMLDialogElement>();
const request = computed(() => prepare(props.session, action.value, focus.value, context.value));
// Sources give Claude something to work from before anyone speaks.
const empty = computed(() => {
  const { turns, topic, decisions } = props.session;
  return !linked.value.length && !turns.length && !topic && !decisions.length && !request.value.items.length;
});
const blocked = computed(() => missingModel.value || (action.value === 'Briefing' && !linked.value.length) ||
  (!focus.value.trim() && (action.value === 'Ask Claude' || empty.value)));
let controller: AbortController;

function compose(task: 'Checkpoint' | 'Ask Claude', followUp?: string) {
  parentReview.value = followUp ? review.value : undefined;
  drafts.value.followUp = followUp ?? '';
  context.value = 'continue';
  action.value = task;
  mode.value = 'new';
  error.value = '';
  void nextTick(() => question.value?.focus());
}

function closeRequest() {
  if (parentReview.value) {
    review.value = parentReview.value;
    mode.value = 'review';
  } else mode.value = 'transcript';
}

function openReview(item: Review, history = false) {
  fromHistory.value = history;
  closed.value = undefined;
  review.value = item;
  mode.value = 'review';
}

function closeReview() {
  if (!fromHistory.value) closed.value = review.value;
  mode.value = fromHistory.value ? 'history' : 'transcript';
}

function editItem(section: Section) {
  mode.value = 'design';
  const flow = section === 'architecture'
    ? designItems(props.session).findLast(i => i.section === section && flowSteps(i.text)) : undefined;
  void nextTick(() => design.value?.edit(section, flow));
}
const discussionLine = ref(0);
const playback = ref<Turn[]>([]);
const playing = computed(() => playback.value.length > 0);
let timer: number;
onBeforeUnmount(() => clearTimeout(timer));
function playDiscussion() {
  mode.value = 'transcript';
  clearTimeout(timer);
  const lines = [
    { speaker: 'Tom', time: 25, text: 'The event bus retains seven days of updates. Billing can replay the last three.' },
    { speaker: 'Asha', time: 32, text: 'What if Billing is offline for longer than a week?' },
  ];
  function finish() {
    discussionLine.value = props.session.turns.length + 1;
    props.session.turns.push(...lines);
    playback.value = [];
  }
  if (playing.value) return finish();

  function speak(index: number) {
    const line = lines[index]!;
    const words = line.text.split(' ');
    playback.value.push({ ...line, text: '' });
    const turn = playback.value[index]!;
    function nextWord() {
      const word = words.shift()!;
      turn.text += (turn.text ? ' ' : '') + word;
      if (words.length) timer = window.setTimeout(nextWord, word.endsWith('.') ? 650 : 375);
      else if (index + 1 < lines.length) timer = window.setTimeout(() => speak(index + 1), 850);
      else finish();
    }
    nextWord();
  }
  speak(0);
}
function sampleCheckpoint() {
  // Scripted, like the rest of the tour. No file or ticket is read.
  const references: Reference[] = [
    { source: 'event-bus', location: 'src/retention.ts', line: 3, lines: [[2, "  topic: 'account-lifecycle',"], [3, '  retentionDays: 7,'], [4, '});']] },
    { source: 'Linear', location: 'BILL-42', line: 0, item: true, title: 'Billing missed updates after the March outage', quote: 'Billing was offline for nine days. The first two days of updates were gone.' },
  ];
  const item: Review = { action: 'Checkpoint', focus: '', time: Date.now(), references,
    text: 'Billing can recover from three days offline. How will it catch up after more than a week?' };
  finishReview(props.session, item, prepare(props.session, 'Checkpoint', '', 'continue'),
    [{ section: 'constraints', target: 0, text: 'The event bus retains seven days of updates.', sources: [discussionLine.value], references }]);
  openReview(item);
  discussionLine.value = 0;
}
defineExpose({ playDiscussion, playing, editItem, recordDecision: () => dialog.value?.showModal() });

async function run() {
  const s = props.session;
  const snapshot = request.value;
  const { prompt, session } = snapshot;
  if (props.tour || running.value || blocked.value) return;
  const challenge = action.value === 'Challenge';
  const sources = linked.value.map(source => source.id);
  // Separate checks start without this conversation, so give them the whole discussion.
  const investigate = challenge && deep.value && sources.length ? prepare(s, 'Challenge', focus.value, 'all').prompt : undefined;
  running.value = true;
  emit('busy', true);
  error.value = '';
  mode.value = 'review';
  review.value = { action: action.value, focus: focus.value.trim(), text: '', time: Date.now() };
  controller = new AbortController();
  try {
    const response = await fetch('/checkpoint', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mobber': '1' },
      body: JSON.stringify({ prompt, session, challenge, model:selectedModel.value, ...(sources.length ? { sources, investigate } : {}) }), signal: controller.signal,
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
        if (event.notice) (review.value.notices ??= []).push(event.notice);
        if (event.opened && !review.value.opened?.includes(event.opened)) (review.value.opened ??= []).push(event.opened);
        if (event.text && event.session) {
          review.value.text = event.text;
          if (review.value.action === 'Challenge' && event.challenges) review.value.challenges = event.challenges;
          if (event.references?.length) review.value.references = event.references;
          if (event.unverified) review.value.unverified = event.unverified;
          s.claude = event.session;
          finishReview(s, review.value, snapshot, event.changes);
          focus.value = '';
          parentReview.value = closed.value = undefined;
          fromHistory.value = false;
          context.value = 'continue';
          deep.value = false;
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
    <Transcript :session :tour :playback :speech-ready @setup="emit('setup')" :expanded="mode === 'transcript'" @busy="emit('audioBusy', $event)" @capture="emit('capture', $event)">
      <nav aria-label="Design workspace">
        <button :disabled="running" :aria-pressed="mode === 'transcript'" @click="mode='transcript'"><AudioLines />Transcript</button>
        <button ref="designTab" :disabled="running" :aria-pressed="mode === 'design'" @click="mode='design'"><FileText />Design
          <small v-if="changeCount" class="count" :aria-label="changeCount + ' pending changes'">{{ changeCount }}</small>
        </button>
        <button :disabled="running" :aria-pressed="mode === 'decisions'" @click="mode='decisions'"><CircleCheck />Decisions <small v-if="session.decisions.length">{{ session.decisions.length }}</small></button>
        <button :disabled="running" :aria-pressed="mode === 'history'" @click="mode='history'"><History />History <small v-if="session.reviews.length">{{ session.reviews.length }}</small></button>
      </nav>
      <div v-if="mode === 'transcript' && closed && !saveFailed" class="saved-response">
        <span role="status">{{ closed.action }} saved in History</span>
        <button class="text" @click="openReview(closed)">Reopen</button>
        <button class="icon" aria-label="Hide confirmation" @click="closed = undefined"><X /></button>
      </div>
    </Transcript>
    <form v-if="mode === 'new'" class="task" @submit.prevent="run">
      <div class="task-content">
        <div class="row">
          <h2>{{ action === 'Checkpoint' ? 'Catch up the room' : 'Ask Claude' }}</h2>
          <button class="icon" type="button" aria-label="Close request" @click="closeRequest"><X /></button>
        </div>
        <p v-if="action === 'Checkpoint'">Claude will review what changed, flag contradictions and suggest updates to the design. You choose what to keep.</p>
        <p v-else-if="parentReview">Follow up on this challenge. Edit the question before sending it to Claude.</p>
        <div v-else class="actions" :class="{ five: linked.length }">
          <button v-for="tool in linked.length ? [briefing, ...tools] : tools" :key="tool.label" type="button" :aria-pressed="action === tool.label"
            :title="tool.info" @click="action = action === tool.label ? 'Ask Claude' : tool.label">
            <component :is="tool.icon" />{{ tool.label }}
          </button>
        </div>
        <label v-if="linked.length && action === 'Challenge' && !parentReview" class="deep">
          <input v-model="deep" type="checkbox">
          <span>Investigate in depth <small>Slower, uses more tokens</small></span>
        </label>
        <label :class="{ 'follow-up': parentReview }">{{ action === 'Ask Claude' ? 'Question' : 'Focus' }} <small v-if="action !== 'Ask Claude'">Optional</small>
          <textarea ref="question" v-model="focus" :rows="parentReview ? 6 : linked.length ? 2 : 3" :placeholder="action === 'Checkpoint' ? 'Anything to pay particular attention to?' : 'How would replay work after a three-day outage?'" />
        </label>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="metadata">
        <strong>{{ contextLabel }}</strong>
        <p>Design, topic, decisions and {{ request.count }}
          {{ session.claude && context !== 'all' ? 'new or edited' : '' }} {{ request.count === 1 ? 'line' : 'lines' }}.</p>
        <p v-if="linked.length" class="readable">Claude can also read {{ linked.map(source => source.name).join(', ') }}.</p>
        <div class="row">
          <button type="button" class="text" @click="preview?.showModal()">Preview text ({{ request.count }})</button>
          <button v-if="session.claude" type="button" class="text" @click="advanced?.showModal()">Advanced context</button>
          <button v-if="linked.length" type="button" class="text" @click="emit('sources')">Sources ({{ linked.length }})</button>
        </div>
      </div>
      <div class="row model-choice">
        <select class="source" aria-label="Claude model" title="Claude model" v-model="selectedModel">
          <option :value="undefined">{{ claudeDefaultLabel }}</option>
          <option v-if="missingModel && selectedModel" :value="selectedModel" disabled>
            {{ models.claude ? 'Unavailable · ' + modelName(selectedModel) : 'Finding models…' }}
          </option>
          <option v-for="id in models.claude" :key="id" :value="id" :title="id">{{ modelName(id) }}</option>
        </select>
        <button class="primary send" :disabled="blocked"><Send />Send to Claude</button>
      </div>
    </form>
    <Design ref="design" v-else-if="mode === 'design'" :session @review="proposed = $event"
      @project="project('Working design', $event)" @decide="dialog?.showModal()" @download="emit('download')" />
    <div v-else-if="mode === 'review' && review" class="stack response">
      <div class="row response-title">
        <h2>{{ review.action }}</h2>
        <span class="spacer"></span>
        <button v-if="!running" class="text" @click="mode = 'history'"><History />{{ saveFailed ? 'History' : 'Saved in History' }}</button>
        <button v-if="running" class="plain" @click="controller.abort()"><Square />Stop</button>
        <button v-else class="icon" aria-label="Close response" @click="closeReview"><X /></button>
      </div>
      <div class="result">
        <p v-if="review.focus">{{ review.focus }}</p>
        <p v-if="running" role="status">{{ review.opened?.length && !review.text ? 'Reading ' + review.opened.at(-1) + '…' : 'Claude is responding…' }}</p>
        <p v-for="notice in review.notices" :key="notice" class="notice">{{ notice }}</p>
        <Markdown v-if="running || review.action !== 'Challenge' || review.challenges" :text="review.text" />
        <Sources v-if="!running" :session :references="review.references" />
        <ChallengeList v-if="!running && review.action === 'Challenge'" :session :review @explore="compose('Ask Claude', $event)" />
        <p v-if="review.unverified" class="notice">Left out {{ review.unverified }} design {{ review.unverified === 1 ? 'change' : 'changes' }}, because Claude cited something it didn’t open.</p>
        <p v-if="review.designResult === 'invalid'" role="alert">Couldn't verify the proposed changes. Your design is unchanged.</p>
        <small v-else-if="review.designResult === 'unchanged'">{{ review.action === 'Challenge' ? 'No other edits suggested.' : 'Claude suggested no design changes.' }}</small>
        <small v-else-if="review.designResult === 'discarded'">Design changes discarded.</small>
        <small v-else-if="review.designResult">Applied in design version {{ review.designResult }}.</small>
        <details v-if="review.opened?.length" class="opened">
          <summary>Claude opened {{ review.opened.length }} {{ review.opened.length === 1 ? 'item' : 'items' }}</summary>
          <small v-for="item in review.opened" :key="item">{{ item }}</small>
        </details>
        <div class="row response-actions" v-if="!running">
          <button class="plain" @click="dialog?.showModal()"><Plus />Record decision</button>
          <button class="primary" :disabled="!slide" @click="project(review.action, slide)"><MonitorUp />Show on projector</button>
        </div>
      </div>
      <button v-if="review.suggestions?.length" class="review-link" @click="proposed = review">
        <FileText />Review {{ review.suggestions.length }} design {{ review.suggestions.length === 1 ? 'change' : 'changes' }}
        <span class="spacer"></span><ChevronRight />
      </button>
    </div>
    <div v-else-if="mode === 'history'" class="stack">
      <h2>Session history</h2>
      <p v-if="!session.reviews.length">Your checkpoints and questions will appear here.</p>
      <div class="result">
        <button v-for="r in session.reviews" :key="r.time" class="list-row" @click="openReview(r, true)">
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
      <button v-if="tour" class="primary" :disabled="!discussionLine" @click="sampleCheckpoint"><ClipboardList />Sample checkpoint</button>
      <template v-else>
        <button class="primary" @click="compose('Checkpoint')"><ClipboardList />Checkpoint</button>
        <button class="plain" @click="compose('Ask Claude')"><MessageSquare />Ask Claude</button>
      </template>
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
  <dialog ref="advanced" aria-labelledby="context-title" class="context-options">
    <div class="row"><h2 id="context-title">Advanced context</h2><button class="icon" aria-label="Close context" @click="advanced?.close()"><X /></button></div>
    <p>Every request includes the current design, topic and approved decisions.</p>
    <label>
      <input type="radio" v-model="context" value="continue" name="context" />
      <span>Continue this conversation<small>Keep earlier questions and answers in context. Send only new or edited transcript lines.</small></span>
    </label>
    <label v-if="session.design?.length">
      <input type="radio" v-model="context" value="design" name="context" />
      <span>Fresh start with the design<small>Get a second opinion using the design and only new or edited lines. Leave out previous answers and earlier discussion.</small></span>
    </label>
    <label>
      <input type="radio" v-model="context" value="all" name="context" />
      <span>Fresh start with the full transcript<small>Reconsider everything said in this session without Claude’s earlier answers.</small></span>
    </label>
    <p>After a successful fresh start, follow-ups continue in the new conversation. Earlier responses stay in History.</p>
    <button class="primary" @click="advanced?.close()">Done</button>
  </dialog>
  <dialog ref="preview" aria-label="Checkpoint preview">
    <div class="row"><h2>Text for Claude</h2><button aria-label="Close" class="icon" @click="preview?.close()"><X /></button></div>
    <p>Claude Code saves the conversation on this Mac. Each checkpoint sends text to Anthropic using your signed-in account.</p>
    <p><strong>{{ contextLabel }}.</strong> Includes {{ session.design?.length ? 'design v' + session.design.length + ', ' : '' }}approved decisions and
      {{ request.count }} transcript {{ request.count === 1 ? 'line' : 'lines' }}. Pending suggestions stay out of the document.</p>
    <p v-if="linked.length">Claude can also read {{ linked.map(source => source.name).join(', ') }}. What it reads goes to Anthropic too.</p>
    <pre>{{ request.prompt }}</pre>
  </dialog>
</template>

<style scoped>
.five { grid-template-columns: repeat(3, 1fr) }
.desk .five button { padding: 6px 4px; min-height: 34px }
.five svg { display: none }
.readable { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden }
/* The Sources button still shows the count on a short screen. */
@media (max-height: 800px) { .readable { display: none } }
.deep { display: flex; align-items: center; gap: 9px; cursor: pointer }
.deep input { width: 16px; height: 16px; margin: 0; accent-color: var(--purple); flex: none }
.notice { margin-top: 8px; padding: 9px 12px; border-radius: 8px; background: #fff6dc; color: #5c4300; font-size: 14px }
.opened { margin-top: 12px; font-size: 13px }
.opened summary { color: var(--muted); cursor: pointer }
.opened small { display: block; margin-top: 3px; overflow-wrap: anywhere }
</style>

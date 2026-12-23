<script setup lang="ts">
import { computed, ref, watch, watchEffect } from 'vue';
import { ChevronDown, Columns2, Columns3, Download, Grid2x2, Monitor, MonitorOff, Plus, X } from '@lucide/vue';
import Board from './Board.vue';
import { boardFor, exampleSession, roomKey, type Capture, type Room } from './board';
import Desk from './Desk.vue';
import LinkedSources from './LinkedSources.vue';
import Setup from './Setup.vue';
import Tour from './Tour.vue';
import { refreshModels } from './useModels';
import { updateSources } from './useLinked';
import { exportDesign } from './design';
import { exportNotes, newSession, type Session, type Slide } from './session';

const key = 'mobber.sessions.v1';
const demo = import.meta.env.MODE === 'demo';
const sessions = ref<Session[]>(demo ? [] : JSON.parse(localStorage.getItem(key) || '[]'));
const welcome = ref(!sessions.value.length);
const intro = ref<HTMLDialogElement>();
const setup = ref<InstanceType<typeof Setup>>();
const tour = ref<Session>();
const operating = computed(() => !welcome.value && !tour.value && !demo);
if (!sessions.value.length) sessions.value.push(newSession());
const session = computed(() => tour.value ?? sessions.value[0]!);
const dialog = ref<HTMLDialogElement>();
const desk = ref<InstanceType<typeof Desk>>();
const linked = ref<InstanceType<typeof LinkedSources>>();
const layouts = { Split: Columns2, Grid: Grid2x2, Columns: Columns3 };
const layout = ref<keyof typeof layouts>('Split');
const sizes = ref({ Split: 45, Grid: 50, Columns: 37.5 });
const content = computed(() => boardFor(session.value));
const board = computed(() => ({ ...content.value, layout: layout.value, proposalSize: sizes.value[layout.value] }));
const topicDialog = ref<HTMLDialogElement>();
const topic = ref('');
const presenting = ref<'board' | Slide>();
const capture = ref<Capture>('Mic off');
const shareError = ref(false);
const audioBusy = ref(false);
const reviewing = ref(false);
const busy = computed(() => audioBusy.value || reviewing.value);
const saveFailed = ref(false);
let projector: Window | null = null;

watch(sessions, () => {
  if (demo) return;
  try {
    localStorage.setItem(key, JSON.stringify(sessions.value));
    saveFailed.value = false;
  } catch { saveFailed.value = true; }
}, { deep: true, immediate: true });

function clearRoom() {
  localStorage.removeItem(roomKey);
  presenting.value = undefined;
}
clearRoom();
watch(operating, (active, _, cleanup) => {
  if (!active) return;
  const refresh = () => {
    refreshModels();
    // The dialog reports a fault. A server that is restarting keeps the last list.
    updateSources().catch(() => {});
  };
  refresh();
  window.addEventListener('focus', refresh);
  cleanup(() => window.removeEventListener('focus', refresh));
}, { immediate: true });
window.addEventListener('pagehide', clearRoom);

watchEffect(() => {
  const view = presenting.value;
  if (!view) return;
  const room: Room = {
    capture: capture.value, seconds: session.value.seconds,
    ...(view === 'board' ? { board: board.value } : { slide: view }),
  };
  try { localStorage.setItem(roomKey, JSON.stringify(room)); }
  catch { clearRoom(); shareError.value = true; }
});

watch(presenting, (view, _, onCleanup) => {
  if (!view) return;
  const poll = window.setInterval(() => { if (projector?.closed) clearRoom(); }, 1000);
  onCleanup(() => window.clearInterval(poll));
});

function show(view: 'board' | Slide) {
  shareError.value = false;
  if (!projector || projector.closed) {
    projector = window.open('#room', 'mobber-projector-' + location.port, 'popup,width=1280,height=800');
    if (!projector) return window.alert('Allow pop-ups for Mobber to open the projector.');
  } else if (presenting.value === view) projector.focus();
  presenting.value = view;
}
function startTour() {
  if (busy.value) return;
  clearRoom();
  dialog.value?.close();
  welcome.value = false;
  tour.value = exampleSession();
}
function exitTour() {
  clearRoom();
  tour.value = undefined;
  welcome.value = demo;
}
function switchTo(target: 'new' | 'example' | number) {
  if (busy.value) return;
  clearRoom();
  const selected = typeof target === 'number' ? sessions.value.splice(target, 1)[0]!
    : target === 'example' ? exampleSession() : newSession(undefined, session.value.linked);
  sessions.value.unshift(selected);
  dialog.value?.close();
}
function download(designOnly = false) {
  const text = designOnly ? exportDesign(session.value) : exportNotes(session.value);
  const file = new Blob([text], { type: 'text/markdown' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = (session.value.title || 'Mobber') + (designOnly ? ' - design.md' : '.md');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
window.addEventListener('beforeunload', event => {
  if (busy.value || saveFailed.value) event.preventDefault();
});
</script>

<template>
  <dialog v-if="welcome" ref="intro" class="welcome" aria-labelledby="welcome-title"
    @cancel.prevent="!demo && (welcome = false)" @vue:mounted="intro?.showModal()">
    <div class="brand"><img src="/mark.svg" alt="">Mobber</div>
    <h1 id="welcome-title">Welcome to Mobber</h1>
    <p>Give the room a shared design board. Keep your transcript, drafts and suggested changes on your laptop.</p>
    <div class="rehearse">
      <strong>Try a two-minute design session</strong>
      <p>Help a team recover three days of missed events. Edit their diagram and review a sample checkpoint without a microphone, downloads or sign-in.</p>
      <button class="primary" @click="startTour">Take the tour</button>
    </div>
    <p v-if="demo">This demo uses fictional data. Edits last only for the tour.</p>
    <button v-else class="plain" @click="welcome = false">Skip tour and start a session</button>
  </dialog>
  <header class="bar">
    <div class="brand"><img src="/mark.svg" alt="">Mobber</div>
    <button v-if="operating" class="plain" aria-label="Switch or start a session" @click="dialog?.showModal()">Sessions<ChevronDown /></button>
    <div class="spacer"></div>
    <div class="board-layout" :class="{ sharing: presenting }" role="group" aria-label="Board layout">
      <button v-for="(icon, name) in layouts" :key="name" :aria-pressed="layout === name"
        :aria-label="name + ' layout'" :title="name + ' layout'" @click="layout = name">
        <component :is="icon"><path v-if="name === 'Split'" d="M12 12h9" /></component>
        <span>{{ name }}</span>
      </button>
    </div>
    <div class="spacer"></div>
    <Setup v-if="operating" ref="setup" :busy />
    <button class="plain" aria-label="Export Markdown" title="Export Markdown" @click="download()"><Download /><span>Export</span></button>
    <button v-if="presenting" class="plain" @click="clearRoom"><MonitorOff />Clear screen</button>
    <button class="dark" @click="show('board')" title="Share the board and follow saved changes on the projector"><Monitor />
      {{ presenting === 'board' ? 'Board live' : presenting ? 'Show board' : 'Share live board' }}
    </button>
  </header>
  <main class="workspace">
    <div v-if="saveFailed" role="alert">Local storage is full. Export your notes before closing this tab.</div>
    <div v-if="shareError" role="alert">There isn't enough browser storage to share this view. Export your notes first.</div>
    <Tour v-if="tour" :session :live="presenting === 'board'" :playing="!!desk?.playing" @exit="exitTour" @discuss="desk?.playDiscussion()" />
    <div v-else class="title">
      <input v-model.lazy="session.title" aria-label="Session title" maxlength="100" @blur="session.title = session.title.trim() || 'Untitled session'">
      <span v-if="presenting" class="saved" role="status"><i></i>{{ presenting === 'board' ? 'Sharing saved board changes' : 'On projector · ' + presenting.heading }}</span>
      <span v-else-if="!saveFailed" class="saved"><i></i>Saved in this browser</span>
      <LinkedSources v-if="operating" ref="linked" :session />
    </div>
    <div class="columns">
      <Board :board operator :reviewing :can-open-example="operating && !busy" @example="switchTo('example')"
        @resize="sizes[layout] = $event"
        @edit="desk?.editItem($event)" @decide="desk?.recordDecision()"
        @topic="topic = session.topic ?? ''; topicDialog?.showModal()" />
      <Desk v-if="!welcome" ref="desk" :key="session.id" :session :save-failed :tour="!!tour"
        :speech-ready="!!setup?.ready" @setup="setup?.open()" @sources="linked?.open()" @audio-busy="audioBusy = $event" @capture="capture = $event"
        @busy="reviewing = $event" @show="show" @download="download(true)"/>
    </div>
  </main>
  <dialog ref="topicDialog" aria-labelledby="topic-title">
    <form @submit.prevent="session.topic = topic.trim(); topicDialog?.close()">
      <div class="row"><h2 id="topic-title">Discussing now</h2><button class="icon" type="button" aria-label="Close" @click="topicDialog?.close()"><X /></button></div>
      <label>Question or topic<textarea autofocus v-model="topic" rows="3" maxlength="160" placeholder="What does the team need to resolve?" /></label>
      <button v-for="question in board.questions" :key="question" type="button" class="list-row" @click="topic = question.slice(0, 160)">{{ question }}</button>
      <button class="primary">{{ topic.trim() ? 'Set topic' : 'Clear topic' }}</button>
    </form>
  </dialog>
  <dialog ref="dialog" aria-label="Sessions">
    <div class="row"><h2>Sessions</h2><button class="icon" aria-label="Close" @click="dialog?.close()"><X /></button></div>
    <p v-if="busy">Pause capture and finish any pending work to switch sessions.</p>
    <button class="primary" :disabled="busy" @click="switchTo('new')"><Plus />New session</button>
    <button class="text" :disabled="busy" @click="switchTo('example')">Open example board</button>
    <button class="text" :disabled="busy" @click="startTour">Replay the tour</button>
    <button v-for="(s, i) in sessions" :key="s.id" class="list-row" :disabled="busy" @click="switchTo(i)">
      <strong>{{ s.title }}</strong><small>{{ i === 0 ? 'Current' : s.turns.length + ' entries' }}</small>
    </button>
  </dialog>
</template>

<style scoped>
.welcome { width: min(92vw, 490px); padding: 30px }
.welcome h1 { font-size: 28px; letter-spacing: -1px }
.welcome p { margin-top: 8px }
.rehearse { border-radius: 14px; background: var(--pale); padding: 20px }
.rehearse p { color: #424965; margin-bottom: 16px }
.welcome button { width: 100% }
</style>

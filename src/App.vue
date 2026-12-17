<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronDown, Download, Monitor, MonitorOff, Plus, X } from '@lucide/vue';
import Transcript from './Transcript.vue';
import Desk from './Desk.vue';
import { exportDesign } from './design';
import { exportNotes, newSession, type Session, type Slide } from './session';

const key = 'mobber.sessions.v1';
const sessions = ref<Session[]>(JSON.parse(localStorage.getItem(key) || '[]'));
if (!sessions.value.length) sessions.value.push(newSession());
const session = computed(() => sessions.value[0]!);
const dialog = ref<HTMLDialogElement>();
const presenting = ref(false);
const audioBusy = ref(false);
const reviewing = ref(false);
const busy = computed(() => audioBusy.value || reviewing.value);
const saveFailed = ref(false);
const storedSlide = 'mobber.room';
let projector: Window | null = null;

watch(sessions, () => {
  try {
    localStorage.setItem(key, JSON.stringify(sessions.value));
    saveFailed.value = false;
  } catch { saveFailed.value = true; }
}, { deep: true, immediate: true });

function clearRoom() {
  localStorage.removeItem(storedSlide);
  presenting.value = false;
}
clearRoom();

function show(slide: Slide) {
  if (!projector || projector.closed) openRoom();
  if (!projector) return;
  localStorage.setItem(storedSlide, JSON.stringify(slide));
  presenting.value = true;
}
function openRoom() {
  if (projector && !projector.closed) return projector.focus();
  projector = window.open('/#room', 'mobber-projector', 'popup,width=1140,height=820');
  if (!projector) window.alert('Allow pop-ups for Mobber to open the projector.');
}
function switchTo(index?: number) {
  if (busy.value) return;
  clearRoom();
  const selected = index === undefined ? newSession() : sessions.value.splice(index, 1)[0]!;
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
  <header class="bar">
    <div class="brand"><img src="/mark.svg" alt="">Mobber</div>
    <button class="plain" aria-label="Switch or start a session" @click="dialog?.showModal()">Sessions<ChevronDown /></button>
    <div class="spacer"></div>
    <button class="plain" aria-label="Export Markdown" title="Export Markdown" @click="download()"><Download /><span>Export</span></button>
    <button v-if="presenting" class="plain" @click="clearRoom"><MonitorOff />Clear screen</button>
    <button class="dark" @click="openRoom"><Monitor />Projector</button>
  </header>
  <main class="workspace">
    <div v-if="saveFailed" role="alert">Local storage is full. Export your notes before closing this tab.</div>
    <div class="title">
      <input v-model="session.title" aria-label="Session title" maxlength="100" @blur="session.title = session.title.trim() || 'Untitled session'">
      <span v-if="!saveFailed" class="saved"><i></i>Saved in this browser</span>
    </div>
    <div class="columns">
      <Transcript :key="'mic'+session.id" :session @busy="audioBusy = $event"/>
      <Desk :key="'desk'+session.id" :session @busy="reviewing = $event" @show="show" @download="download(true)"/>
    </div>
  </main>
  <dialog ref="dialog" aria-label="Sessions">
    <div class="row"><h2>Sessions</h2><button class="icon" aria-label="Close" @click="dialog?.close()"><X /></button></div>
    <p v-if="busy">Pause capture and finish any pending work to switch sessions.</p>
    <button class="primary" :disabled="busy" @click="switchTo()"><Plus />New session</button>
    <button v-for="(s, i) in sessions" :key="s.id" class="list-row" :disabled="busy" @click="switchTo(i)">
      <strong>{{ s.title }}</strong><small>{{ i === 0 ? 'Current' : s.turns.length + ' entries' }}</small>
    </button>
  </dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, toRef, watch } from 'vue';
import { ArrowUp, AudioLines, Check, ChevronDown, FileText, Mic, Pause, Pencil, Play, ShieldCheck, Users, X } from '@lucide/vue';
import LocalCorrections from './LocalCorrections.vue';
import { useAudio } from './audio';
import SpeechStats from './SpeechStats.vue';
import { labels, type Mode, type Source } from './streams';
import { editTurn, assignSpeaker, nameVoice, numberedVoice, renameVoice, speakerName, timestamp, transcriptBlocks, validSpeakerName, type Session, type Turn } from './session';
import type { Capture } from './board';

const props = defineProps<{ session: Session; expanded: boolean; tour: boolean; playback: Turn[]; speechReady: boolean }>();
const emit = defineEmits<{ busy: [value: boolean]; capture: [value: Capture]; setup: [] }>();
const mode = ref<Mode>('mic');
let confirmedMic = false;
const introSource = ref<Source>('mic');
const { start, pause, recording, starting, pending, engine, residentBytes, batches, inputs, sources, error,
  active, sampleSeconds, introError, cancel } = useAudio(toRef(props, 'session'), props.tour);
const busy = computed(() => recording.value || starting.value || !!pending.value);
watch(busy, value => emit('busy', value));
const introductions = ref<HTMLDialogElement>();
const introName = ref('');
const participant = ref<HTMLInputElement>();
const enrolled = computed(() => [...new Set(active.value.map(id => props.session.names[id]).filter(Boolean))]);
const introOpen = ref(false);
watch(() => recording.value ? (introOpen.value ? 'Introducing' : 'Recording') : props.session.seconds ? 'Paused' : 'Mic off',
  value => emit('capture', value), { immediate: true });
function openIntroductions() {
  if (!props.speechReady) return emit('setup');
  introName.value = '';
  introSource.value = mode.value === 'call' ? 'call' : 'mic';
  introError.value = '';
  introOpen.value = true;
  introductions.value?.showModal();
  participant.value?.focus();
}
function closeIntroductions() {
  if (pending.value) return;
  if (busy.value) cancel();
  introOpen.value = false;
  introductions.value?.close();
}
watch(pending, async count => {
  if (!count && introOpen.value && !introError.value) {
    introName.value = '';
    await nextTick();
    participant.value?.focus();
  }
});
const note = ref('');
const list = ref<HTMLElement>();
const edit = ref<HTMLDialogElement>();
const editText = ref<HTMLTextAreaElement>();
const consent = ref<HTMLDialogElement>();
const speaker = ref('');
const text = ref('');
const rename = ref(false);
const current = ref<Turn>();
const sections = ref<Turn[]>([]);
const blocks = computed(() => {
  const rows = transcriptBlocks(props.session);
  for (const { speaker, time, text } of props.playback) rows.push({ name: speaker, time, text, turns: [] });
  return rows;
});
const voices = computed(() => [...new Set([...blocks.value.map(block => block.name), ...Object.values(props.session.names)])]);
const speakers = computed(() => voices.value.filter(name => name !== 'Note' && name !== 'Unknown'));
const picker = ref<HTMLDialogElement>();
const passage = ref<(typeof blocks.value)[number]>();
const others = computed(() => speakers.value.filter(name => name !== passage.value?.name));
const voiceName = ref('');
const nameError = ref('');
const mergeDialog = ref<HTMLDialogElement>();
const merge = ref<{ from: string; to: string; confirm: () => void }>();

async function askToMerge(names: { from: string; to: string }, retry: (confirmed: string) => void) {
  merge.value = { ...names, confirm: () => retry(names.to) };
  await nextTick();
  mergeDialog.value?.showModal();
}

function openPicker(block: (typeof blocks.value)[number]) {
  passage.value = block;
  voiceName.value = '';
  nameError.value = '';
  picker.value?.showModal();
}

function saveName(confirmed?: string) {
  const result = nameVoice(props.session, passage.value!.turns, voiceName.value, confirmed);
  if (typeof result === 'object') return askToMerge(result, saveName);
  nameError.value = result ?? '';
  if (!nameError.value) void finishPicker();
}

function moveTo(name: string) {
  assignSpeaker(props.session, active.value, passage.value!.turns, name);
  void finishPicker();
}

async function finishPicker() {
  const { turns } = passage.value!;
  picker.value?.close();
  // Changing the label can merge paragraphs or remove the original speaker button.
  await nextTick();
  const index = blocks.value.findIndex(block => block.turns.includes(turns[0]!));
  list.value?.children[index]?.querySelector('button')?.focus();
}

function initial(name: string) {
  return /^Speaker \d+$/.test(name) ? name.slice(8) : name[0]?.toUpperCase();
}

function capture() {
  if (recording.value) pause();
  else if (starting.value) cancel();
  else if (!props.speechReady) emit('setup');
  else if (mode.value === 'mic' && confirmedMic && props.session.seconds) void start('mic');
  else consent.value?.showModal();
}

function confirmRecording() {
  consent.value?.close();
  confirmedMic = mode.value === 'mic';
  void start(mode.value);
}

function add() {
  if (!note.value.trim()) return;
  props.session.turns.push({ speaker: 'Note', text: note.value.trim(), time: props.session.seconds });
  note.value = '';
}

function sample() {
  const s = props.session;
  if (s.title === 'Untitled session') s.title = 'Account lifecycle events';
  s.turns.push(
    { speaker: 'Asha', text: 'We need each consumer to recover missed account updates after an outage.', time: 0 },
    { speaker: 'Tom', text: 'What if we hold events for 30 days and let consumers replay from their last offset?', time: 8 },
    { speaker: 'Mina', text: 'A replay could send the same notification twice. How would we prevent that?', time: 15 },
  );
}

function editBlock(turns: Turn[]) {
  sections.value = turns;
  current.value = undefined;
  if (turns.length === 1) correct(turns[0]!);
  edit.value?.showModal();
}
function correct(turn: Turn) {
  current.value = turn;
  speaker.value = speakerName(props.session, turn);
  text.value = turn.text;
  rename.value = false;
  void nextTick(() => editText.value?.focus());
}
function save(confirmed?: string) {
  const turn = current.value!;
  if (rename.value && Object.hasOwn(props.session.names, turn.speaker)) {
    const conflict = renameVoice(props.session, turn.speaker, speaker.value.trim(), confirmed);
    if (conflict) return askToMerge(conflict, save);
  } else if (speaker.value.trim() !== speakerName(props.session, turn)) {
    assignSpeaker(props.session, active.value, [turn], speaker.value.trim());
  }
  editTurn(turn,text.value.trim());
  edit.value?.close();
}
// On narrow screens the status line can wrap when transcription finishes.
watch([() => props.session.turns.length, pending, () => props.playback.at(-1)?.text], async ([,, words], [,, previous]) => {
  const el = list.value;
  if (el && (props.playback.length || el.scrollHeight - el.scrollTop - el.clientHeight < 90)) {
    await nextTick();
    el.scrollTop = el.scrollHeight;
    if (words && !previous) el.scrollIntoView({ block: 'nearest' });
  }
});
</script>

<template>
  <SpeechStats v-if="!tour" :batches :engine :resident-bytes :pending="introOpen ? 0 : pending" :seconds="session.seconds" />
  <div v-if="tour" class="capture">Sample session · Microphone off</div>
  <div v-else class="capture" :class="{ recording }">
    <div class="audio-row">
      <button class="record" @click="capture">
        <Pause v-if="recording"/><AudioLines v-else-if="mode === 'call'"/><Mic v-else/>
        {{ introOpen && recording ? 'Introducing' : recording ? 'Pause' : starting ? 'Cancel' : !speechReady ? 'Set up recording' : session.seconds ? 'Resume' : 'Start recording' }}
      </button>
      <select v-if="!recording && !starting" v-model="mode" aria-label="Recording source" class="source" @change="error = ''">
        <option v-for="(name,key) in labels" :key="key" :value="key">{{ name }}</option>
      </select>
      <div v-else class="meters">
        <div v-for="key in sources" :key="key">
          {{ key === 'mic' ? 'Mic' : sources.length === 1 ? 'System · Mic off' : 'System' }}
          <svg class="meter" viewBox="0 0 340 56" preserveAspectRatio="none" aria-hidden="true">
            <line v-for="(level,i) in inputs[key].levels" :key="i" :x1="i*5+2" :x2="i*5+2"
              :y1="26 - 24*level" :y2="30 + 24*level"/>
          </svg>
        </div>
      </div>
      <span v-if="recording || starting || session.seconds" class="clock">{{ timestamp(session.seconds) }}</span>
    </div>
    <div class="audio-info" role="status">
      <div class="capture-state">
        <span class="live" :aria-hidden="!recording">Recording</span>
        <span :aria-hidden="!starting || recording">Connecting…</span>
        <span v-if="!recording && !starting">{{ session.seconds ? 'Paused' : speechReady ? 'Ready' : 'Setup needed' }}</span>
      </div>
      <span v-if="pending && !introOpen">Transcribing {{ pending > 1 ? '('+pending+')' : '…' }}</span>
      <span v-else :title="engine || undefined"><ShieldCheck />Local transcription</span>
      <button class="introduce" :disabled="busy" @click="openIntroductions">
        <Users />{{ enrolled.length ? 'Speakers (' + enrolled.length + ')' : 'Introduce speakers' }}
      </button>
    </div>
    <LocalCorrections :session :pending />
  </div>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="recording && !introOpen && sources.includes('mic') && inputs.mic.silent >= 50" role="status" class="silence">No microphone signal. Check your input level.</p>
  <p v-if="recording && !introOpen && sources.includes('call') && inputs.call.silent >= 50" role="status" class="silence">
    System audio is quiet.
    <template v-if="mode === 'call'">Your microphone is off. To include your voice, pause and select <strong>{{ labels.both }}</strong>.</template>
    <template v-else>If you hear someone on the call, check your Mac’s system audio recording permission.</template>
  </p>
  <slot />
  <section v-show="expanded" class="conversation" aria-label="Conversation">
    <div ref="list" class="feed" :aria-live="tour ? 'polite' : undefined" :aria-busy="!!playback.length">
      <div v-if="!session.turns.length" class="empty">
        <div class="illustration" aria-hidden="true">
          <div class="bubble left"><span></span><span></span><span></span></div>
          <div class="bubble right"><AudioLines /></div>
        </div>
        <h3>{{ recording ? 'Listening for speech' : 'Capture the discussion' }}</h3>
        <p>{{ recording ? 'Speech appears in short batches, usually within 20 seconds.' : 'Record the room, audio from your Mac or both. You can edit the words and speaker names as you go.' }}</p>
        <button v-if="!recording && !pending && !starting" class="text" @click="sample"><Play />Try a sample discussion</button>
      </div>
      <article v-for="(block,i) in blocks" :key="i" class="turn">
        <div class="avatar" aria-hidden="true" :class="'voice'+(voices.indexOf(block.name) % 4)">
          <FileText v-if="block.name === 'Note'" />
          <template v-else>{{ initial(block.name) }}</template>
        </div>
        <div class="words">
          <button v-if="block.turns.length && (numberedVoice(session, block.turns) || (block.name !== 'Note' && speakers.some(name => name !== block.name)))"
            class="speaker-switch" aria-haspopup="dialog" title="Change speaker"
            :aria-label="'Change speaker for ' + block.name + ' at ' + timestamp(block.time)"
            @click="openPicker(block)">
            {{ block.name }}<ChevronDown aria-hidden="true" />
          </button>
          <strong v-else>{{ block.name }}</strong>
          <time>{{ timestamp(block.time) }}<template v-if="block.turns[0]?.call"> · System audio</template></time>
          <p>{{ block.text }}</p>
        </div>
        <button v-if="block.turns.length" class="icon" :aria-label="'Edit entry ' + (i+1)" @click="editBlock(block.turns)"><Pencil /></button>
      </article>
    </div>
    <form class="compose" @submit.prevent="add">
      <textarea v-model="note" rows="2" aria-label="Add a note" placeholder="Add a note or paste a transcript…" @keydown.meta.enter.prevent="add" @keydown.ctrl.enter.prevent="add"></textarea>
      <button class="primary icon" :disabled="!note.trim()" aria-label="Add note" title="Add note (⌘ Enter)"><ArrowUp /></button>
    </form>
  </section>
  <dialog ref="introductions" aria-labelledby="intro-title" class="introductions" @cancel.prevent="closeIntroductions">
    <div class="row">
      <h2 id="intro-title">Introduce speakers</h2>
      <button class="icon" aria-label="Close introductions" :disabled="!!pending" @click="closeIntroductions"><X /></button>
    </div>
    <p>Check everyone agrees. Mobber doesn’t notify the call. Ask each person to speak alone for about 10 seconds.</p>
    <div class="roster" v-if="enrolled.length" role="status">
      <span v-for="(name,i) in enrolled" :key="i"><Check />{{ name }}</span>
    </div>
    <form @submit.prevent="!busy && introName.trim() && start(introSource, introName.trim())">
      <label>Audio source
        <select v-model="introSource" :disabled="busy" class="source">
          <option value="mic">Microphone</option>
          <option value="call">System audio (remote speaker)</option>
        </select>
      </label>
      <p v-if="introSource === 'call'">Ask the remote speaker to talk. This samples sound from all apps on your Mac, including notifications. To introduce yourself, choose Microphone.</p>
      <label>Speaker name
        <input ref="participant" v-model="introName" :disabled="busy" maxlength="80" autocomplete="off" placeholder="Use a distinct name for each person" required>
      </label>
      <blockquote>“Hi, I’m {{ introName.trim() || '[your name]' }}. My role on the team is … Today I’d like us to work out …”</blockquote>
      <template v-if="recording">
        <div class="row"><strong>Recording introduction</strong>{{ Math.ceil(10 - sampleSeconds) }}s left</div>
        <progress aria-label="Introduction progress" :value="sampleSeconds" max="10"></progress>
        <p v-if="inputs[introSource].silent >= 50" role="alert">No audio detected from {{ labels[introSource] }}.</p>
      </template>
      <p v-if="introError" role="alert">{{ introError }}</p>
      <div class="row">
        <button type="button" class="plain" :disabled="!!pending" @click="closeIntroductions">{{ busy ? 'Cancel' : 'Done' }}</button>
        <button type="button" v-if="recording" class="primary" :disabled="sampleSeconds < 5" @click="pause">Finish sample</button>
        <button v-else class="primary" :disabled="busy || !introName.trim()">
          <AudioLines v-if="introSource === 'call'"/><Mic v-else/>{{ pending ? 'Checking voice…' : starting ? 'Connecting…' : enrolled.includes(introName.trim()) ? 'Record again' : 'Record introduction' }}
        </button>
      </div>
    </form>
    <p class="privacy">Mobber keeps a voice reference in memory for this session and discards the audio on this Mac. The introduction stays out of the transcript and Claude checkpoints.</p>
  </dialog>
  <dialog ref="consent" aria-labelledby="capture-title">
    <h2 id="capture-title">Record {{ labels[mode] }}?</h2>
    <p v-if="mode === 'call'"><strong>Your microphone stays off.</strong> To include your voice, choose <strong>{{ labels.both }}</strong>.</p>
    <p v-if="mode !== 'mic'">Mobber captures audio from <strong>all apps on this Mac</strong>, including notifications and other calls. It doesn’t notify participants. Pause Mobber when the meeting ends.</p>
    <p v-if="mode === 'both'"><strong>Muting your call leaves Mobber’s microphone on.</strong> Headphones help prevent echo.</p>
    <p>Ask everyone first. Mobber processes audio on this Mac and discards it after transcription. Text goes to Anthropic when you submit a Claude request or enable recurring Claude corrections.</p>
    <div class="row">
      <button class="plain" @click="consent?.close()">Cancel</button>
      <button class="primary" @click="confirmRecording"><AudioLines v-if="mode === 'call'"/><Mic v-else/>{{ mode === 'mic' ? 'Start microphone' : 'Start recording' }}</button>
    </div>
  </dialog>
  <dialog ref="picker" aria-labelledby="speaker-title" @close="passage = undefined">
    <div class="row">
      <h2 id="speaker-title">Change speaker</h2>
      <button class="icon" aria-label="Close" @click="picker?.close()"><X /></button>
    </div>
    <template v-if="passage">
      <div class="passage">
        <strong>{{ passage.name }}</strong> <time>{{ timestamp(passage.time) }}</time>
        <p>{{ passage.text }}</p>
      </div>
      <form v-if="numberedVoice(session, passage.turns)" class="name-voice" @submit.prevent="saveName()">
        <label for="voice-name">Name {{ passage.name }}</label>
        <div class="row">
          <input id="voice-name" v-model="voiceName" list="voice-names" placeholder="Type or choose a name" autocomplete="off"
            :aria-invalid="!!nameError" aria-describedby="name-scope" maxlength="80" required @input="nameError = ''">
          <datalist id="voice-names">
            <option v-for="name in speakers.filter(validSpeakerName)" :key="name" :value="name" />
          </datalist>
          <button class="primary" :disabled="!voiceName.trim()">Save name</button>
        </div>
        <p id="name-scope">This updates every {{ passage.name }} entry and future matches in this session. You can confirm a merge if the name is already in use.</p>
        <p v-if="nameError" role="alert">{{ nameError }}</p>
      </form>
      <div v-if="others.length" role="group" aria-labelledby="assign-label">
        <strong id="assign-label">Assign only this paragraph to</strong>
        <button v-for="name in others" :key="name"
          class="speaker-option" @click="moveTo(name)">
          <span aria-hidden="true" class="avatar" :class="'voice'+(voices.indexOf(name) % 4)">{{ initial(name) }}</span>
          {{ name }}
        </button>
      </div>
    </template>
  </dialog>
  <dialog ref="edit" aria-label="Edit transcript">
    <div class="row"><h2>{{ current ? 'Edit transcript' : 'Choose a section to edit' }}</h2><button type="button" class="icon" aria-label="Close" @click="edit?.close()"><X /></button></div>
    <div v-if="!current">
      <button v-for="(turn,i) in sections" :key="i" class="list-row" @click="correct(turn)">
        <time>{{ timestamp(turn.time) }}</time><span>{{ turn.text }}</span>
      </button>
    </div>
    <form v-else @submit.prevent="save()">
      <label>Speaker<input v-model="speaker" maxlength="80" list="speaker-names" required></label>
      <datalist id="speaker-names">
        <option v-for="name in voices" :key="name" :value="name" />
      </datalist>
      <label v-if="Object.hasOwn(session.names, current.speaker)" class="check">
        <input type="checkbox" v-model="rename">Rename this voice throughout the session
      </label>
      <details v-if="current.original && current.original !== current.text"><summary>Original wording</summary><p>{{ current.original }}</p></details>
      <label>Text<textarea ref="editText" v-model="text" rows="5" required></textarea></label>
      <button class="primary" :disabled="!speaker.trim() || !text.trim()">Save changes</button>
    </form>
  </dialog>
  <dialog ref="mergeDialog" aria-labelledby="merge-title" aria-describedby="merge-details" @close="merge = undefined">
    <h2 id="merge-title">Merge speakers?</h2>
    <p id="merge-details"><strong>{{ merge?.to }}</strong> is already in this session. Merge only if <strong>{{ merge?.from }}</strong> is the same person. All past and future entries for this voice will use <strong>{{ merge?.to }}</strong>.</p>
    <p>If they’re different people, cancel and add a surname or initial.</p>
    <div class="row">
      <button class="plain" autofocus @click="mergeDialog?.close()">Cancel</button>
      <button class="primary" @click="mergeDialog?.close(); merge?.confirm()">Merge</button>
    </div>
  </dialog>
</template>

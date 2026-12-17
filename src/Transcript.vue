<script setup lang="ts">
import { computed, nextTick, ref, toRef, watch } from 'vue';
import { ArrowUp, AudioLines, Check, ChevronDown, FileText, Mic, Pause, Pencil, Play, ShieldCheck, Users, X } from '@lucide/vue';
import { useAudio } from './audio';
import { assignSpeaker, nameVoice, numberedVoice, speakerName, timestamp, transcriptBlocks, type Session, type Turn } from './session';
import type { Capture } from './board';

const props = defineProps<{ session: Session; expanded: boolean }>();
const emit = defineEmits<{ busy: [value: boolean]; capture: [value: Capture] }>();
const { start, pause, recording, starting, pending, engine, levels, error, silent,
  active, sampleSeconds, introError, cancelIntro } = useAudio(toRef(props, 'session'));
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
  introName.value = '';
  introError.value = '';
  introOpen.value = true;
  introductions.value?.showModal();
  participant.value?.focus();
}
function closeIntroductions() {
  if (pending.value) return;
  if (busy.value) cancelIntro();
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
const blocks = computed(() => transcriptBlocks(props.session));
const voices = computed(() => [...new Set([...blocks.value.map(block => block.name), ...Object.values(props.session.names)])]);
const speakers = computed(() => voices.value.filter(name => name !== 'Note' && name !== 'Unknown'));
const picker = ref<HTMLDialogElement>();
const passage = ref<(typeof blocks.value)[number]>();
const others = computed(() => speakers.value.filter(name => name !== passage.value?.name));
const voiceName = ref('');
const nameError = ref('');

function openPicker(block: (typeof blocks.value)[number]) {
  passage.value = block;
  voiceName.value = '';
  nameError.value = '';
  picker.value?.showModal();
}

function saveName() {
  nameError.value = nameVoice(props.session, passage.value!.turns, voiceName.value) ?? '';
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
  else if (props.session.seconds) void start();
  else consent.value?.showModal();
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
function save() {
  const turn = current.value!;
  if (rename.value && Object.hasOwn(props.session.names, turn.speaker)) {
    props.session.names[turn.speaker] = speaker.value.trim();
  } else if (speaker.value.trim() !== speakerName(props.session, turn)) {
    assignSpeaker(props.session, active.value, [turn], speaker.value.trim());
  }
  turn.text = text.value.trim();
  edit.value?.close();
}
// On narrow screens the status line can wrap when transcription finishes.
watch([() => props.session.turns.length, pending], async () => {
  const el = list.value;
  if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 90) {
    await nextTick();
    el.scrollTop = el.scrollHeight;
  }
});
</script>

<template>
  <div class="capture" :class="{ recording }">
    <div class="audio-row">
      <button :disabled="starting" class="record" @click="capture">
        <Pause v-if="recording"/><Mic v-else/>
        {{ introOpen && recording ? 'Introducing' : recording ? 'Pause' : starting ? 'Connecting…' : session.seconds ? 'Resume' : 'Start recording' }}
      </button>
      <svg class="meter" viewBox="0 0 340 56" preserveAspectRatio="none" aria-hidden="true">
        <line v-for="(level,i) in levels" :key="i" :x1="i*5+2" :x2="i*5+2"
          :y1="26 - 24*level" :y2="30 + 24*level"/>
      </svg>
      <span class="clock">{{ timestamp(session.seconds) }}</span>
    </div>
    <div class="audio-info" role="status">
      <span v-if="recording" class="live">Recording</span>
      <span v-else-if="session.seconds">Paused</span>
      <span v-if="pending && !introOpen">Transcribing {{ pending > 1 ? '('+pending+')' : '…' }}</span>
      <span v-else><ShieldCheck />{{ engine ? 'Local · ' + engine : 'Local transcription' }}</span>
      <button class="introduce" :disabled="busy" @click="openIntroductions">
        <Users />{{ enrolled.length ? 'Speakers (' + enrolled.length + ')' : 'Introduce speakers' }}
      </button>
    </div>
  </div>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-else-if="recording && silent" role="alert">No audio detected. Check your microphone and input level.</p>
  <slot />
  <section v-show="expanded" class="conversation" aria-label="Conversation">
    <div ref="list" class="feed">
      <div v-if="!session.turns.length" class="empty">
        <div class="illustration" aria-hidden="true">
          <div class="bubble left"><span></span><span></span><span></span></div>
          <div class="bubble right"><AudioLines /></div>
        </div>
        <h3>{{ recording ? 'Listening to the room' : 'Capture the discussion' }}</h3>
        <p>{{ recording ? 'Speech appears in short batches, usually within 20 seconds.' : 'Record the room or add notes below. You can edit the words and speaker names as you go.' }}</p>
        <button v-if="!recording && !pending && !starting" class="text" @click="sample"><Play />Try a sample discussion</button>
      </div>
      <article v-for="(block,i) in blocks" :key="i" class="turn">
        <div class="avatar" aria-hidden="true" :class="'voice'+(voices.indexOf(block.name) % 4)">
          <FileText v-if="block.name === 'Note'" />
          <template v-else>{{ initial(block.name) }}</template>
        </div>
        <div class="words">
          <button v-if="numberedVoice(session, block.turns) || (block.name !== 'Note' && speakers.some(name => name !== block.name))"
            class="speaker-switch" aria-haspopup="dialog" title="Change speaker"
            :aria-label="'Change speaker for ' + block.name + ' at ' + timestamp(block.time)"
            @click="openPicker(block)">
            {{ block.name }}<ChevronDown aria-hidden="true" />
          </button>
          <strong v-else>{{ block.name }}</strong>
          <time>{{ timestamp(block.time) }}</time>
          <p>{{ block.text }}</p>
        </div>
        <button class="icon" :aria-label="'Edit entry ' + (i+1)" @click="editBlock(block.turns)"><Pencil /></button>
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
    <p>Ask each person to speak alone from their seat for about 10 seconds. Check they agree first.</p>
    <div class="roster" v-if="enrolled.length" role="status">
      <span v-for="(name,i) in enrolled" :key="i"><Check />{{ name }}</span>
    </div>
    <form @submit.prevent="!busy && introName.trim() && start(introName.trim())">
      <label>Speaker name
        <input ref="participant" v-model="introName" :disabled="busy" maxlength="80" autocomplete="off" placeholder="Use a distinct name for each person" required>
      </label>
      <blockquote>“Hi, I’m {{ introName.trim() || '[your name]' }}. My role on the team is … Today I’d like us to work out …”</blockquote>
      <template v-if="recording">
        <div class="row"><strong>Recording introduction</strong>{{ Math.ceil(10 - sampleSeconds) }}s left</div>
        <progress aria-label="Introduction progress" :value="sampleSeconds" max="10"></progress>
        <p v-if="silent" role="alert">No audio detected. Check your microphone.</p>
      </template>
      <p v-if="introError" role="alert">{{ introError }}</p>
      <div class="row">
        <button type="button" class="plain" :disabled="!!pending" @click="closeIntroductions">{{ busy ? 'Cancel' : 'Done' }}</button>
        <button type="button" v-if="recording" class="primary" :disabled="sampleSeconds < 5" @click="pause">Finish sample</button>
        <button v-else class="primary" :disabled="busy || !introName.trim()">
          <Mic />{{ pending ? 'Checking voice…' : starting ? 'Connecting…' : enrolled.includes(introName.trim()) ? 'Record again' : 'Record introduction' }}
        </button>
      </div>
    </form>
    <p class="privacy">Mobber keeps a voice reference in memory for this session and discards the audio on this Mac. The introduction stays out of the transcript and Claude checkpoints.</p>
  </dialog>
  <dialog ref="consent" aria-labelledby="capture-title">
    <h2 id="capture-title">Ready to record?</h2>
    <p>Check everyone agrees. Audio is processed on this Mac and discarded after transcription. Transcript text stays in this browser until you send it to Claude.</p>
    <div class="row">
      <button class="plain" @click="consent?.close()">Cancel</button>
      <button class="primary" @click="consent?.close(); start()"><Mic />Start microphone</button>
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
      <form v-if="numberedVoice(session, passage.turns)" class="name-voice" @submit.prevent="saveName">
        <label for="voice-name">Name {{ passage.name }}</label>
        <div class="row">
          <input id="voice-name" v-model="voiceName" placeholder="Speaker name" autocomplete="off"
            :aria-invalid="!!nameError" aria-describedby="name-scope" maxlength="80" required @input="nameError = ''">
          <button class="primary" :disabled="!voiceName.trim()">Save name</button>
        </div>
        <p id="name-scope">This updates every {{ passage.name }} entry and future matches in this session.</p>
        <p v-if="nameError" role="alert">{{ nameError }}</p>
      </form>
      <div v-if="others.length" role="group" aria-labelledby="assign-label">
        <strong id="assign-label">Assign this paragraph to</strong>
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
    <form v-else @submit.prevent="save">
      <label>Speaker<input v-model="speaker" maxlength="80" list="speaker-names" required></label>
      <datalist id="speaker-names">
        <option v-for="name in voices" :key="name" :value="name" />
      </datalist>
      <label v-if="Object.hasOwn(session.names, current.speaker)" class="check">
        <input type="checkbox" v-model="rename">Rename this voice throughout the session
      </label>
      <label>Text<textarea ref="editText" v-model="text" rows="5" required></textarea></label>
      <button class="primary" :disabled="!speaker.trim() || !text.trim()">Save changes</button>
    </form>
  </dialog>
</template>

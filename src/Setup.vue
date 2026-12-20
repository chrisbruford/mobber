<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Settings, X } from '@lucide/vue';
import SetupStatus from './SetupStatus.vue';
import { models, refreshModels } from './useModels';
import type { speechStatus } from '../setup';

defineProps<{ busy: boolean }>();
const dialog = ref<HTMLDialogElement>();
const status = ref<ReturnType<typeof speechStatus>>();
const ready = computed(() => !!status.value?.ready);
const checking = ref(false);
const error = ref(false);
const mic = ref<'Not tested' | 'Checking' | 'Allowed' | 'Needs attention'>('Not tested');
const transcription = computed(() => {
  if (status.value?.progress) return 'Preparing';
  if (checking.value) return 'Checking';
  if (error.value || status.value?.failed) return 'Needs attention';
  if (!status.value?.supported) return 'Unavailable';
  return ready.value ? 'Ready' : 'Pending';
});

function availability(ids?: string[]) {
  if (!ids) return 'Checking';
  return ids.length ? 'Ready' : 'No models';
}
let timer: number;
let closed = false;

async function check(download = false) {
  if (checking.value) return;
  clearTimeout(timer);
  checking.value = true;
  try {
    const reply = await fetch(download ? '/setup/speech' : '/setup', {method:'POST', headers:{'X-Mobber':'1'}});
    if (!reply.ok) throw Error();
    status.value = await reply.json();
    error.value = false;
    if (!closed && status.value?.progress) timer = window.setTimeout(check, 1500);
  } catch {
    status.value = undefined;
    error.value = true;
  } finally { checking.value = false; }
}

async function testMic() {
  mic.value = 'Checking';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio:true});
    stream.getTracks().forEach(track => track.stop());
    mic.value = 'Allowed';
  } catch { mic.value = 'Needs attention'; }
}

function open() {
  dialog.value?.showModal();
  if (!status.value?.progress) void check();
  refreshModels();
}
defineExpose({ ready, open });
onMounted(() => check());
onBeforeUnmount(() => { closed = true; clearTimeout(timer); });
</script>

<template>
  <button class="plain setup" title="Setup" aria-label="Setup" @click="open"><Settings /><span>{{ status?.progress ? 'Preparing…' : 'Setup' }}</span></button>
  <dialog ref="dialog" aria-labelledby="setup-title">
    <div class="row"><h2 id="setup-title">Setup</h2><button class="icon" aria-label="Close setup" @click="dialog?.close()"><X /></button></div>
    <h3 class="row">Board and typed notes<SetupStatus label="Ready" /></h3>
    <section>
      <h3 class="row">Local transcription<SetupStatus :label="transcription" /></h3>
      <p v-if="error" role="alert">Couldn’t reach Mobber. Check the local server.</p>
      <p v-else-if="!status">Checking this computer…</p>
      <p v-else-if="!status.supported">Requires an Apple silicon Mac with macOS 14 or later and arm64 Node.</p>
      <p v-else-if="!status.installed">Build the speech helper with <code>pnpm build:speech</code>, then check again.</p>
      <template v-else-if="status.progress">
        <p role="status">{{ status.progress }}</p>
        <progress aria-label="Preparing transcription"></progress>
        <p>You can close this panel. Keep Mobber running.</p>
      </template>
      <template v-else-if="ready">
        <p>{{ status.whisper ? 'Whisper and SpeakerKit' : 'Cohere and Nemotron' }} ready. Audio stays on your Mac.</p>
        <small>{{ status.systemAudio ? 'System audio requires macOS 14.2+ and recording permission.' : 'For optional system audio, build the helper with pnpm call.' }}</small>
        <button class="text" :disabled="checking || busy" @click="check(true)">Verify and repair models</button>
      </template>
      <template v-else>
        <p v-if="status.failed" role="alert">Setup failed. Check free space, network access and the terminal for details. Retrying reuses verified files.</p>
        <p v-else>{{ status.whisper ? 'Download Whisper and SpeakerKit' : 'Download Cohere and Nemotron (about 4.3 GB), Whisper and SpeakerKit' }} from Hugging Face. Allow access to Documents for the model cache.</p>
        <button class="primary" :disabled="checking || busy" @click="check(true)">{{ status.failed ? 'Retry download' : 'Download speech models' }}</button>
      </template>
    </section>
    <section>
      <h3 class="row">Microphone<SetupStatus :label="mic" /></h3>
      <p v-if="mic === 'Needs attention'">Check browser and system permissions.</p>
      <p v-else-if="mic === 'Not tested'">Check access without saving or sending audio.</p>
      <button class="text" :disabled="busy || mic === 'Checking'" @click="testMic">Test microphone access</button>
    </section>
    <section>
      <h3>Optional AI tools</h3>
      <h4 class="row">Claude checkpoints and questions<SetupStatus :label="availability(models.claude)" /></h4>
      <p v-if="models.claude?.length === 0">Install Claude Code and run <code>claude auth login</code> with your subscription.</p>
      <h4 class="row">Local corrections with Ollama<SetupStatus :label="availability(models.local)" /></h4>
      <p v-if="models.local?.length === 0">Install Ollama and run <code>ollama pull qwen3.5:9b</code>. Recording works without it.</p>
    </section>
    <div class="row">
      <button class="plain" :disabled="checking" @click="check(); refreshModels(true)">Check again</button>
      <button class="primary" @click="dialog?.close()">Done</button>
    </div>
  </dialog>
</template>

<style scoped>
dialog { padding-block: 20px; max-height: 92dvh }
dialog > * + * { margin-top: 12px }
section { padding-top: 12px; border-top: 1px solid var(--line) }
h3 { font-size: 16px }
h4 { margin: 10px 0 0; font-size: 14px; font-weight: 500 }
p, small { display: block; font-size: 14px; margin-block: 6px }
progress { width: 100%; accent-color: var(--purple) }
@media (max-width: 1150px) { .setup span { display: none } }
</style>

<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue';
import { Check, ChevronRight, LoaderCircle, Pencil, RefreshCw, ShieldCheck, SpellCheck, Undo2, X } from '@lucide/vue';
import { timestamp, type Session } from './session';
import { excerptParts, validPair, validTerm, type Rule } from './corrections';
import { modelName } from './models';
import { models } from './useModels';
import { useCorrections } from './useCorrections';

const props = defineProps<{ session:Session; pending:number }>();
const { enabled,model,remote,available,queue,status,checking,duration,check,stop,decide,message,undo,
  books,scope,entries,changeScope,changeRule,storageError } = useCorrections(props.session,toRef(props,'pending'));
const panel = ref<HTMLDialogElement>();
const selectedName = computed(() => (remote.value ? 'Claude ' : '') + modelName(model.value));
const item = computed(() => queue.value[0]);
const schedule = computed(() => remote.value
  ? 'Ask Claude every minute, including earlier lines' : 'Check for corrections every minute on this Mac');
const refresh = computed(() => checking.value ? 'Cancel check' : remote.value ? 'Ask Claude now' : 'Check now');
const notice = computed(() => checking.value ? '' : status.value === 'unavailable' ? 'Check unavailable. Open Corrections for details.' :
  status.value === 'pressure' ? 'Paused for memory pressure.' : status.value === 'busy' ? 'Another check is running.' : '');
const editing = ref(false);
const replacement = ref('');
const invalid = ref(false);
const parts = computed(() => item.value ? excerptParts(item.value) : []);
const repeated = computed(() => parts.value.length > 2);
const selected = ref<number[]>([]);
watch(item,() => { editing.value = false; invalid.value = false; selected.value = []; });
function accept() {
  if (!item.value) return;
  invalid.value = !decide(item.value,'accept',editing.value ? replacement.value.trim() : item.value.to,
    repeated.value ? selected.value : undefined);
}

const project = ref('');
const newProject = ref(false);
const draft = ref<Rule>({kind:'protect',from:'',to:''});
const editingRule = ref<number>();
const kinds = {protect:'Protect',never:'Never suggest',prefer:'Suggest'};
function clearDraft() {
  editingRule.value = undefined;
  draft.value = {kind:'protect',from:'',to:''};
}
function selectScope(name:string) {
  newProject.value = name === '+';
  if (!newProject.value) {
    changeScope(name);
    project.value = '';
    clearDraft();
  }
}
const canSave = computed(() => draft.value.kind === 'protect' ? validTerm(draft.value.from.trim()) :
  validPair(draft.value.from.trim(),draft.value.to.trim()));
function saveRule() {
  if (!canSave.value) return;
  const { kind,from,to } = draft.value;
  changeRule({kind,from:from.trim(),to:kind === 'protect' ? '' : to.trim()},editingRule.value);
  clearDraft();
}
</script>

<template>
  <div class="local-strip">
    <button class="local-switch" role="switch" :aria-checked="enabled" :disabled="!available && !enabled" :aria-label="schedule" :title="schedule"
      :aria-describedby="remote ? 'claude-checks' : undefined" @click="enabled = !enabled"><i></i></button>
    <button class="open-checks" aria-haspopup="dialog" title="Review corrections and edit dictionary"
      :aria-label="`Review ${remote ? 'Claude' : 'local'} corrections, ${queue.length} to review`"
      @click="panel?.showModal()">
      Corrections<b v-if="queue.length">{{ queue.length }}</b><ChevronRight v-else/>
    </button>
    <button class="refresh-check" :aria-label="refresh" :title="refresh"
      :aria-describedby="remote ? 'claude-checks' : undefined" :disabled="!checking && (!available || !!pending || !session.turns.length)"
      @click="checking ? stop() : check(true)">
      <LoaderCircle v-if="checking"/><RefreshCw v-else/>
    </button>
    <label class="correction-model">
      <ShieldCheck v-if="!remote && available"/>
      <select class="source" v-model="model" aria-label="Correction model" :title="selectedName">
        <option v-if="!available" :value="model" disabled>
          {{ available === undefined ? 'Finding models…' : session.corrections?.model ? 'Unavailable · ' + selectedName : 'Choose a model' }}
        </option>
        <optgroup label="On this Mac · Ollama">
          <option v-if="!models.local?.length" disabled>{{ models.local ? 'No local models found' : 'Looking for Ollama…' }}</option>
          <option v-for="id in models.local" :key="id" :value="id" :title="id">{{ modelName(id) }}</option>
        </optgroup>
        <optgroup label="Remote · Anthropic">
          <option v-if="!models.claude?.length" disabled>{{ models.claude ? 'No Claude models found' : 'Looking for Claude…' }}</option>
          <option v-for="id in models.claude" :key="id" :value="id" :title="id">Claude {{ modelName(id) }}</option>
        </optgroup>
      </select>
    </label>
  </div>
  <small v-if="remote" id="claude-checks" class="check-note">Checks send text and dictionary rules to Anthropic.</small>
  <small v-if="notice" class="check-note" role="status">{{ notice }}</small>
  <Teleport to="body">
  <dialog ref="panel" class="local-panel" aria-labelledby="corrections-title">
    <div class="row">
      <h2 id="corrections-title"><SpellCheck/>Transcript corrections</h2>
      <button class="icon" aria-label="Close corrections" @click="panel?.close()"><X/></button>
    </div>
    <div class="local-controls">
      <p v-if="remote">Claude checks send recent text, selected dictionary terms and feedback to Anthropic. A check can use several requests on your subscription. Audio stays on this Mac.</p>
      <p v-else>Checks run on this Mac. Confirming a spelling can trigger a review of earlier lines. You choose which edits to apply.</p>
      <small v-if="remote">Recurring checks can also send earlier lines, even while paused. They stop when you switch models, dictionaries or sessions, or reload.</small>
      <p v-if="status === 'unavailable'" role="alert">
        <template v-if="remote">Claude check unavailable. Check your Claude Code sign-in and subscription limits, then ask again.</template>
        <template v-else>Local check unavailable. Install Ollama and run <code>ollama pull {{ model }}</code>, then retry.</template>
        Recording can continue.
      </p>
      <p v-else-if="checking">Checking…</p>
      <p v-else-if="pending">Waiting for transcription to finish.</p>
      <p v-else-if="status === 'pressure'">Paused for memory pressure. Try again when memory is available.</p>
      <p v-else-if="status === 'busy'">Another check is running. Try again shortly.</p>
      <small v-if="duration">Last check took {{ (duration/1000).toFixed(1) }} s</small>
    </div>

    <div class="row feedback">
      <span role="status">{{ message || (queue.length ? queue.length + ' to review' : 'No pending suggestions') }}</span>
      <button v-if="undo" class="plain" @click="undo()"><Undo2/>Undo</button>
    </div>
    <section v-if="item" class="suggestion" aria-label="Suggested correction">
      <div class="row">
        <strong>Line #{{ item.line }}</strong><time>{{ timestamp(session.turns[item.line-1]!.time) }}</time>
      </div>
      <p v-if="repeated">Select each occurrence you want to change.</p>
      <p class="excerpt">
        <template v-for="(part,i) in parts" :key="i">
          <mark v-if="i">
            <label v-if="repeated">
              <input v-model="selected" type="checkbox" :value="i-1" :aria-label="`Change ${item.from}, occurrence ${i}`">{{ item.from }}
            </label>
            <template v-else>{{ item.from }}</template>
          </mark>{{ part }}</template>
      </p>
      <label v-if="editing">Replacement<input v-model="replacement" maxlength="50" @keydown.enter.prevent="accept" @input="invalid=false"></label>
      <div v-else class="replacement">
        <del>{{ item.from }}</del> → <strong>{{ item.to }}</strong>
        <button class="icon" aria-label="Edit replacement" @click="editing=true; replacement=item.to"><Pencil/></button>
      </div>
      <p v-if="item.source" class="evidence"><strong>Also heard on #{{ item.source }}</strong> {{ item.evidence }}</p>
      <p v-else-if="item.source === 0" class="evidence">Based on your local dictionary.</p>
      <p v-else class="evidence">Inferred from context. Check the wording before accepting.</p>
      <p v-if="invalid" role="alert">Choose a different term of up to 50 characters. Check blocked pairs or use the transcript editor for substantial changes.</p>
      <div class="row">
        <button class="primary" :disabled="repeated && !selected.length" @click="accept"><Check/>Accept</button>
        <button class="plain" @click="decide(item,'dismiss')">Dismiss</button>
        <div class="spacer"></div>
      </div>
      <div class="row secondary">
        <button class="plain" @click="decide(item,'never')">Never suggest this pair</button>
        <button class="plain" @click="decide(item,'protect')">Protect “{{ item.from }}”</button>
      </div>
    </section>

    <details class="dictionary">
      <summary>Dictionary · {{ scope || 'This session' }} ({{ entries.length }})</summary>
      <p>Accepted suggestions, protected terms and blocked pairs go into the selected dictionary. Editing a transcript line leaves the dictionary unchanged.</p>
      <label>Save and use terms in
        <select class="source" :value="newProject ? '+' : scope" @change="selectScope(($event.target as HTMLSelectElement).value)">
          <option value="">This session only</option>
          <option value="Personal">Personal</option>
          <option v-for="book in books.filter(b => b.name !== 'Personal')" :key="book.name" :value="book.name">{{ book.name }}</option>
          <option value="+">New project…</option>
        </select>
      </label>
      <form v-if="newProject" @submit.prevent="project.trim() && selectScope('Project · ' + project.trim())">
        <label>Project name<input v-model="project" required maxlength="50"></label>
        <button class="primary" :disabled="!project.trim()">Use project</button>
      </form>
      <p v-if="scope">Any session using this dictionary in this browser can use these terms. Session rules still apply. Switching dictionaries clears pending suggestions.</p>
      <p v-if="storageError" role="alert">Browser storage is full. Dictionary changes could not be saved.</p>
      <div v-for="(r,i) in entries" :key="i" class="entry">
        <span>{{ kinds[r.kind] }} <strong>{{ r.from }}</strong><template v-if="r.to"> → {{ r.to }}</template>
          <small v-if="(r.count ?? 0)>1"> ×{{ r.count }}</small></span>
        <button class="icon" :aria-label="'Edit rule for '+r.from" @click="editingRule=i; draft={...r}"><Pencil/></button>
        <button class="icon" :aria-label="'Remove rule for '+r.from" @click="changeRule(undefined,i); clearDraft()"><X/></button>
      </div>
      <form class="rule" @submit.prevent="saveRule">
        <label>Rule
          <select class="source" v-model="draft.kind">
            <option value="protect">Protect a term</option><option value="prefer">Suggest a spelling</option><option value="never">Block a pair</option>
          </select>
        </label>
        <div class="rule-fields">
          <label>Original term<input v-model="draft.from" required maxlength="50"></label>
          <label v-if="draft.kind !== 'protect'">Replacement term<input v-model="draft.to" required maxlength="50"></label>
        </div>
        <small>Use up to 50 characters per term.</small>
        <div class="row">
          <button class="primary" :disabled="!canSave">{{ editingRule === undefined ? 'Add rule' : 'Save rule' }}</button>
          <button v-if="editingRule !== undefined" class="plain" type="button" @click="clearDraft">Cancel</button>
        </div>
      </form>
    </details>
  </dialog>
  </Teleport>
</template>

<style scoped>
.local-strip, .replacement, .entry, .rule-fields { display:flex; align-items:center; gap:8px }
.local-strip { border-top:1px solid #434c6a; margin:10px 0 -5px; padding-top:7px; gap:6px }
.local-strip button { font-size:13px; padding:4px 0; min-height:30px; color:white; gap:6px }
.local-strip button:hover:enabled { background:#414863 }
.local-switch i { border-radius:20px; padding:3px; width:28px; background:#77819e }
.local-switch i::after { content:''; display:block; background:white; width:11px; height:11px; border-radius:50% }
.local-switch[aria-checked=true] i { background:#147c70 }
.local-switch[aria-checked=true] i::after { margin-left:auto }
.local-strip .open-checks { gap:3px; margin-right:auto }
.open-checks b { background:#d9fcf2; color:#105e52; border-radius:6px; padding:2px 5px; font-size:12px }
.local-strip svg { width:15px; height:15px }
.refresh-check { min-width:30px }
.correction-model { display:flex; flex:1; max-width:190px; min-width:0; align-items:center; position:relative }
.correction-model svg { position:absolute; left:8px; pointer-events:none }
.correction-model select { height:31px; padding:3px; font-size:13px; font-weight:430 }
.correction-model svg + select { padding-left:26px }
.check-note { display:block; margin-top:9px; font-size:12px; color:#d4d9ef }
@media (prefers-reduced-motion: no-preference) {
  .refresh-check .lucide-loader-circle { animation:rotate 1s linear infinite }
}
@keyframes rotate { to { transform:rotate(360deg) } }
@container (max-width: 410px) {
  .local-strip { gap:4px }
  .correction-model select { font-size:12px }
  .correction-model svg { left:5px }
  .correction-model svg + select { padding-left:22px }
}
@container (max-width: 365px) {
  .local-strip { flex-wrap:wrap }
  .correction-model { flex-basis:160px; max-width:none }
}
.local-panel { width:min(92vw,550px); font-size:14px; overflow-wrap:anywhere }
.local-panel p { font-size:14px }
.local-controls { background:#f4f5fa; padding:10px 14px 14px; border-radius:12px }
.local-controls p, .local-controls small { display:block; margin-top:6px }
.feedback { color:var(--muted); min-height:38px; margin-top:8px }
.suggestion { margin-top:6px; border:1px solid var(--line); border-radius:12px; padding:16px }
.suggestion > * + *, .dictionary > * + * { margin-top:12px }
.excerpt { color:var(--ink); font-size:16px }
mark { background:#fff1c4; color:inherit }
mark label { display:inline; font:inherit; cursor:pointer; padding:4px 2px }
mark input { vertical-align:middle; accent-color:var(--purple) }
.replacement { color:var(--purple); font-size:16px; flex-wrap:wrap }
del { color:#893551 }
.evidence { border-left:3px solid #bab4fc; padding-left:10px }
.evidence strong { display:block }
.secondary { border-top:1px solid var(--line); padding-top:8px; gap:0 }
.secondary button { font-size:13px; padding:6px }
.dictionary { border-top:1px solid var(--line); padding-top:16px }
summary { cursor:pointer; font-weight:600; padding:5px 0 }
.entry span { flex:1; min-width:0 }
.rule-fields label { flex:1; min-width:0 }
.rule small { display:block; margin-top:8px }
</style>

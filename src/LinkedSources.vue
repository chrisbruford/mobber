<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { Check, FileText, Folder, Lock, Plug, TriangleAlert, X } from '@lucide/vue';
import type { ClaudeServer, LinkedSource, Tool, ToolKind } from './linked';
import type { Session } from './session';
import { ask, linkedTo, saved, setLinked, updateSources } from './useLinked';

const props = defineProps<{ session: Session }>();
const dialog = ref<HTMLDialogElement>();
const heading = ref<HTMLElement>();
const step = ref<'list' | 'servers' | 'connect' | 'tools'>('list');
const titles = { list: 'Sources', servers: 'Add an MCP server', connect: 'Connect to a server', tools: 'Choose what Claude can use' };
const icons = { file: FileText, folder: Folder, mcp: Plug };
const busy = ref('');
const error = ref('');
const removing = ref<LinkedSource>();
const servers = ref<ClaudeServer[]>();
const search = ref('');
const pasted = ref('');
const server = ref<ClaudeServer>();
const url = ref('');
const auth = ref<'token' | 'claude'>('token');
const token = ref('');
const connected = ref<{ check: string; tools: Tool[] }>();
const chosen = ref<string[]>([]);
let controller = new AbortController();

const matches = computed(() => {
  const text = search.value.trim().toLowerCase();
  return servers.value?.filter(s => (s.name + ' ' + s.url).toLowerCase().includes(text)) ?? [];
});
// These services document a read-only token. Other servers may only offer a browser sign-in.
const hints: Record<string, { token: string; readOnly?: string }> = {
  'mcp.linear.app': { readOnly: 'https://mcp.linear.app/mcp/readonly',
    token: 'In Linear, open Settings, Account, Security & Access. Create an API key with only Read permission, and limit it to the teams you need.' },
  'api.githubcopilot.com': { readOnly: 'https://api.githubcopilot.com/mcp/readonly',
    token: 'In GitHub, create a fine-grained personal access token with read-only access to the repositories you need.' },
  'mcp.notion.com': { token: 'A Notion workspace owner creates the token. This needs a Business or Enterprise plan.' },
};
const host = computed(() => URL.canParse(url.value) ? new URL(url.value).host : '');
const hint = computed(() => hints[host.value]);
const groups = computed(() => {
  const about: Record<ToolKind, [string, string]> = {
    read: ['Read only', 'The server says these only read.'],
    open: ['Read, but reach other services', 'Private text could leave with the request. Leave these off unless you need them.'],
    unknown: ['Not labelled', 'The server doesn’t say what these do. Turn on only the ones you know are safe.'],
    change: ['Make changes', 'Always off. A source is only for reading.'],
  };
  return (Object.keys(about) as ToolKind[]).map(kind => ({
    kind, title: about[kind][0], info: about[kind][1], names: connected.value?.tools.filter(t => t.kind === kind).map(t => t.name) ?? [],
  })).filter(g => g.names.length);
});

function go(next: typeof step.value) {
  step.value = next;
  error.value = '';
  removing.value = undefined;
  if (next !== 'connect') token.value = '';
  void nextTick(() => heading.value?.focus());
}
// Cancel stops the server's work too, because it watches the connection.
async function attempt(label: string, work: (signal: AbortSignal) => Promise<void>) {
  if (busy.value) return;
  controller = new AbortController();
  const { signal } = controller;
  busy.value = label;
  error.value = '';
  try { await work(signal); }
  catch (e) { if (!signal.aborted) error.value = (e as Error).message; }
  finally { busy.value = ''; }
}
function open() {
  go('list');
  dialog.value?.showModal();
  updateSources().catch(e => { error.value = (e as Error).message; });
}
defineExpose({ open });
function close() {
  controller.abort();
  token.value = '';
  connected.value = undefined;
}
function pick() {
  const { session } = props;
  void attempt('Choose files or folders in the window that opened.', async signal => {
    for (const id of await updateSources('/pick', undefined, signal)) setLinked(session, id, true);
  });
}
function browse() {
  go('servers');
  void attempt('Finding the servers in your Claude setup…', async signal => { servers.value = await ask('/servers', undefined, signal); });
}
function choose(found: ClaudeServer) {
  controller.abort();
  server.value = found;
  url.value = found.url;
  auth.value = found.signedIn && !hint.value ? 'claude' : 'token';
  go('connect');
}
function paste() {
  if (!URL.canParse(pasted.value.trim())) return void (error.value = 'Enter the full address of the server.');
  const address = pasted.value.trim();
  choose({ name: new URL(address).hostname.replace(/^(mcp|api|www)\./, ''), url: address, connector: false, signedIn: false });
}
function connect() {
  void attempt('Connecting…', async signal => {
    connected.value = await ask('/check', { name: server.value!.name, url: url.value, auth: auth.value,
      token: auth.value === 'token' ? token.value : undefined }, signal);
    chosen.value = connected.value!.tools.filter(t => t.kind === 'read').map(t => t.name);
    go('tools');
  });
}
function add() {
  const { session } = props;
  void attempt('Saving…', async signal => {
    const [id] = await updateSources('/add', { check: connected.value!.check, tools: chosen.value }, signal);
    setLinked(session, id!, true);
    go('list');
  });
}
function remove() {
  const { id } = removing.value!;
  void attempt('Removing…', async signal => {
    try { await updateSources('/remove', { id }, signal); }
    finally { removing.value = undefined; }
    setLinked(props.session, id, false);
  });
}
function toggleGroup(names: string[], on: boolean) {
  chosen.value = [...chosen.value.filter(name => !names.includes(name)), ...(on ? names : [])];
}
</script>

<template>
  <button class="plain linked" @click="open">Sources<small class="count">{{ linkedTo(session).length }}<span class="sr-only"> on in this session</span></small></button>
  <!-- The session title styles its inputs, so keep the dialog out of that row. -->
  <Teleport to="body">
  <dialog ref="dialog" class="linked-dialog" aria-labelledby="linked-title" @close="close">
    <div class="row">
      <h2 id="linked-title" ref="heading" tabindex="-1">{{ step === 'connect' && server ? 'Connect ' + server.name : titles[step] }}</h2>
      <button class="icon" aria-label="Close sources" @click="dialog?.close()"><X /></button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>

    <template v-if="step === 'list'">
      <p>Saved on this Mac. Tick the ones Claude can read in this session.</p>
      <div class="items">
        <div v-for="s in saved" :key="s.id" class="item">
          <label class="check">
            <input type="checkbox" :disabled="s.missing" :checked="!s.missing && session.linked?.includes(s.id)"
              @change="setLinked(session, s.id, ($event.target as HTMLInputElement).checked)">
            <component :is="icons[s.kind]" />
            <span>{{ s.name }}<small>{{ s.detail }}</small><small v-if="s.missing" class="missing">Missing. Claude won’t read it.</small></span>
          </label>
          <button class="icon" :aria-label="'Remove ' + s.name" :disabled="!!busy" @click="removing = s"><X /></button>
          <div v-if="removing?.id === s.id" class="row confirm">
            <strong>Remove it from every session?</strong>
            <button class="plain" @click="removing = undefined">Keep</button>
            <button class="danger" :disabled="!!busy" @click="remove">Remove</button>
          </div>
        </div>
      </div>
      <p v-if="busy" role="status">{{ busy }}</p>
      <h3>Add a source</h3>
      <div class="kinds">
        <button :disabled="!!busy" @click="pick"><span><Folder />File or folder</span><small>Pick it on this Mac</small></button>
        <button :disabled="!!busy" @click="browse"><span><Plug />MCP server</span><small>From your Claude setup</small></button>
      </div>
      <p class="note">Anything Claude reads goes to Anthropic, including secrets committed to a repo. In folders, Claude can’t open .env files, .git or files that Git ignores.
        Turning a source off stops new reads. Claude still remembers what it read in this conversation.</p>
      <div class="row end"><button class="primary" @click="dialog?.close()">Done</button></div>
    </template>

    <template v-else-if="step === 'servers'">
      <p v-if="busy" role="status">{{ busy }}</p>
      <template v-else-if="servers">
        <label>Find a server<input v-model="search" type="search" placeholder="Search by name or address"></label>
        <div class="items servers">
          <button v-for="s in matches" :key="s.url" class="list-row" @click="choose(s)">
            <strong>{{ s.name }}<small>{{ s.url.replace('https://', '') }}</small></strong>
            <small v-if="s.signedIn" class="count">Signed in to Claude</small>
          </button>
          <p v-if="!matches.length">No server matches.</p>
        </div>
      </template>
      <form @submit.prevent="paste">
        <label>Or paste an address<input v-model="pasted" type="url" placeholder="https://"></label>
        <div class="row"><button type="button" class="plain" @click="controller.abort(); go('list')">Back</button>
          <button class="primary" :disabled="!pasted.trim()">Continue</button></div>
      </form>
    </template>

    <form v-else-if="step === 'connect' && server" @submit.prevent="connect">
      <label>Address<input v-model="url" type="url" required :disabled="!!busy"></label>
      <div v-if="hint?.readOnly && url !== hint.readOnly && auth === 'token'" class="row">
        <small>{{ server.name }} also has a read-only address.</small>
        <button type="button" class="text" @click="url = hint.readOnly">Use it</button>
      </div>
      <fieldset v-if="server.signedIn" :disabled="!!busy">
        <legend>How should Claude sign in?</legend>
        <label class="check"><input v-model="auth" type="radio" value="token" name="auth"><span>Read-only token<small>The safest choice, if the server accepts one.</small></span></label>
        <label class="check"><input v-model="auth" type="radio" value="claude" name="auth"><span>Claude’s sign-in<small>For servers that only have a browser sign-in. Mobber never sees it.</small></span></label>
      </fieldset>
      <template v-if="auth === 'token'">
        <label>Read-only token<input v-model="token" type="password" autocomplete="off" spellcheck="false" :disabled="!!busy"></label>
        <small>{{ hint?.token ?? 'Leave this empty if the server needs no sign-in.' }}</small>
      </template>
      <div class="warning"><TriangleAlert />
        <p v-if="auth === 'token'"><strong>Make sure this token is read-only.</strong> Mobber can’t check this. The token stays in this Mac’s Keychain and goes only to {{ host || 'this server' }}.</p>
        <p v-else><strong>This sign-in may also make changes.</strong> The tools you choose next are the only limit on what Claude can do.</p>
      </div>
      <p v-if="busy" role="status">{{ busy }}</p>
      <div class="row">
        <button type="button" class="plain" @click="controller.abort(); go('servers')">Back</button>
        <button class="primary" :disabled="!!busy || !host">Connect</button>
      </div>
    </form>

    <form v-else-if="step === 'tools' && server" @submit.prevent="add">
      <p>Connected to {{ server.name }}.</p>
      <section v-for="g in groups" :key="g.kind" class="tools">
        <Lock v-if="g.kind === 'change'" />
        <label v-if="g.kind === 'read' || g.kind === 'open'" class="check">
          <input type="checkbox" :checked="g.names.every(n => chosen.includes(n))" :indeterminate="g.names.some(n => chosen.includes(n)) && !g.names.every(n => chosen.includes(n))"
            @change="toggleGroup(g.names, ($event.target as HTMLInputElement).checked)">
          <span>{{ g.title }} ({{ g.names.length }})<small>{{ g.info }}</small></span>
        </label>
        <strong v-else>{{ g.title }} ({{ g.names.length }})<small>{{ g.info }}</small></strong>
        <details :open="g.kind === 'unknown'">
          <summary>{{ g.kind === 'change' ? 'Show them' : 'Choose one by one' }}</summary>
          <template v-for="name in g.names" :key="name">
            <small v-if="g.kind === 'change'">{{ name }}</small>
            <label v-else class="check"><input v-model="chosen" type="checkbox" :value="name"><span>{{ name }}</span></label>
          </template>
        </details>
      </section>
      <p v-if="busy" role="status">{{ busy }}</p>
      <div class="row">
        <button type="button" class="plain" :disabled="!!busy" @click="go('connect')">Back</button>
        <button class="primary" :disabled="!!busy || !chosen.length"><Check />{{ chosen.length ? 'Add with ' + chosen.length + (chosen.length === 1 ? ' tool' : ' tools') : 'Choose at least one tool' }}</button>
      </div>
    </form>
  </dialog>
  </Teleport>
</template>

<style scoped>
.linked { border-color: #c9cbe0; background: white; color: var(--purple) }
.count { display: inline-block; padding: 2px 8px; border-radius: 10px; background: var(--pale); color: var(--purple); font-size: 12px; font-weight: 600 }
.linked-dialog { width: min(92vw, 580px) }
h2:focus-visible { outline: none }
h3 { font-size: 15px; letter-spacing: 0 }
.items { max-height: 38dvh; overflow: auto; border-top: 1px solid var(--line) }
.items.servers { max-height: 34dvh }
.item { display: flex; align-items: center; flex-wrap: wrap; border-bottom: 1px solid var(--line) }
.check { align-items: flex-start; flex: 1; min-width: 0; padding: 10px 0; cursor: pointer }
.check input { width: 18px; height: 18px; margin: 1px 0 0; accent-color: var(--purple); flex: none }
.check svg { width: 18px; height: 18px; flex: none; color: var(--purple) }
.check span { min-width: 0; overflow-wrap: anywhere }
.check small, .list-row strong small, .tools strong small { display: block; margin: 2px 0 0; font-weight: 430 }
.missing { color: #982030 }
.confirm { width: 100%; padding-bottom: 10px; font-size: 14px }
.confirm strong { flex: 1 }
.danger { background: #a9293b; color: white }
.danger:hover:enabled { background: #8c1f30 }
.kinds { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px }
.kinds button { flex-direction: column; gap: 3px; min-height: 74px; border-color: #d9ddea }
.kinds span { display: flex; align-items: center; gap: 8px }
.note { padding: 12px 14px; border-radius: 10px; background: #f4f5fa; font-size: 13px }
.end { justify-content: flex-end }
.warning { display: flex; gap: 11px; padding: 12px 14px; border-radius: 10px; background: #fff6dc; color: #5c4300; font-size: 14px }
.warning svg { width: 19px; height: 19px; flex: none }
.warning p { color: inherit }
fieldset { border: 0; padding: 0; min-width: 0 }
/* Keep the main action in view when a long tool list scrolls. */
form > .row:last-child { position: sticky; bottom: -26px; margin-bottom: -26px; padding: 12px 0 26px; background: white }
fieldset .check { padding: 6px 0 }
legend { font-weight: 600; font-size: 14px; padding: 0 }
form > small { display: block; margin-top: 8px }
.tools { position: relative; border-top: 1px solid var(--line); padding: 12px 0 0 }
.tools > svg { position: absolute; width: 18px; height: 18px; color: var(--muted) }
.tools > strong { display: block; padding-left: 27px; font-size: 14px }
.tools details { margin: 2px 0 0 27px; max-height: 26dvh; overflow: auto; font-size: 13px }
.tools summary { color: var(--purple); font-weight: 570; padding: 5px 0; cursor: pointer }
.tools details .check { padding: 6px 0; font-weight: 430 }
.tools details > small { display: block; padding: 3px 0; overflow-wrap: anywhere }
</style>

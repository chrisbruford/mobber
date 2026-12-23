import { execFile, spawn } from 'node:child_process';
import { constants, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { connectServers, toolPrefix, type ServerConfig } from './claude.ts';
import type { Origin } from './evidence.ts';
import { toolKind, type ClaudeServer, type LinkedSource, type Tool } from './src/linked.ts';

const exec = promisify(execFile);
const root = join(homedir(), '.mobber');
const listPath = join(root, 'sources.json');
const maxFolders = 50000;

type Auth = 'token' | 'claude' | 'none';
interface PathSource { id: string; kind: 'file' | 'folder'; name: string; path: string }
interface ServerSource { id: string; kind: 'mcp'; name: string; server: string; url: string; auth: Auth; tools: string[] }
type Saved = PathSource | ServerSource;

// Never replace a list we could not read. It may hold sources that the operator still needs.
function load(): Saved[] {
  if (!existsSync(listPath)) return [];
  try {
    const { sources } = JSON.parse(readFileSync(listPath, 'utf8'));
    if (Array.isArray(sources)) return sources;
  } catch { /* Report both faults below. */ }
  throw Error('Couldn’t read ' + listPath + '. Fix or remove that file, then retry.');
}

function save(sources: Saved[]) {
  mkdirSync(root, { recursive: true });
  writeFileSync(listPath + '.new', JSON.stringify({ sources }, null, 2) + '\n', { mode: 0o600 });
  renameSync(listPath + '.new', listPath);
}

function shortPath(path: string) {
  return path.startsWith(homedir() + '/') ? '~' + path.slice(homedir().length) : path;
}

function describe(s: Saved): LinkedSource {
  if (s.kind !== 'mcp') {
    return { id: s.id, kind: s.kind, name: s.name, detail: shortPath(s.path), ...(existsSync(s.path) ? {} : { missing: true }) };
  }
  const access = { token: 'Token in Keychain', claude: 'Uses Claude’s sign-in', none: 'No sign-in' }[s.auth];
  return { id: s.id, kind: s.kind, name: s.name,
    detail: new URL(s.url).host + ' · ' + s.tools.length + (s.tools.length === 1 ? ' tool' : ' tools') + ' · ' + access };
}

export function listSources() {
  return load().map(describe);
}

function uniqueName(name: string, sources: Saved[]) {
  const taken = new Set(sources.map(s => s.name));
  for (let i = 1; ; i++) {
    const label = i === 1 ? name : name + ' ' + i;
    if (!taken.has(label)) return label;
  }
}

export async function addPaths(paths: string[]) {
  const found: Omit<PathSource, 'id' | 'name'>[] = [];
  const home = await realpath(homedir());
  for (const chosen of paths) {
    const path = await realpath(chosen);
    const info = await stat(path);
    if (home === path || home.startsWith(path === '/' ? path : path + '/')) throw Error('Choose a folder inside your home folder, not all of it.');
    if (path.split('/').some(part => part === '.git' || /^\.env/i.test(part))) throw Error('Mobber doesn’t read .env files or .git folders.');
    if (!info.isFile() && !info.isDirectory()) throw Error('Choose a file or folder.');
    found.push({ kind: info.isFile() ? 'file' : 'folder', path });
  }
  // Load after the awaits so a second request cannot be overwritten.
  const sources = load();
  const added = found.map(item => {
    const existing = sources.find(s => s.kind !== 'mcp' && s.path === item.path);
    if (existing) return existing.id;
    const source = { id: crypto.randomUUID(), ...item, name: uniqueName(basename(item.path), sources) };
    sources.push(source);
    return source.id;
  });
  save(sources);
  return added;
}

// A browser cannot give the server a real path, so open the macOS panel from here.
const panel = `ObjC.import('AppKit');
const app = $.NSApplication.sharedApplication;
app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
const panel = $.NSOpenPanel.openPanel;
panel.canChooseDirectories = true;
panel.canChooseFiles = true;
panel.allowsMultipleSelection = true;
panel.message = 'Choose files or folders that Claude can read';
panel.prompt = 'Add';
app.activateIgnoringOtherApps(true);
const chosen = panel.runModal == $.NSModalResponseOK ? ObjC.unwrap(panel.URLs).map(url => ObjC.unwrap(url.path)) : [];
JSON.stringify(chosen);`;
let picking = false;

export async function pickPaths(signal: AbortSignal) {
  if (process.platform !== 'darwin') throw Error('Choosing a file or folder needs macOS.');
  if (picking) throw Error('The file window is already open.');
  picking = true;
  try {
    const { stdout } = await exec('osascript', ['-l', 'JavaScript', '-e', panel], { signal });
    const paths: string[] = JSON.parse(stdout);
    return paths.length ? await addPaths(paths) : [];
  } finally { picking = false; }
}

// Send the token through stdin. Command arguments are visible to other processes.
async function storeToken(id: string, token: string) {
  if (process.platform !== 'darwin') throw Error('Saving a token needs the macOS Keychain.');
  await new Promise<void>((resolve, reject) => {
    const child = spawn('security', ['-i'], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', reject);
    child.on('close', () => resolve());
    child.stdin.on('error', () => child.kill());
    child.stdin.end('add-generic-password -U -s Mobber -a ' + id + ' -X ' + Buffer.from(token).toString('hex') + '\n');
  });
  // The interactive mode exits successfully even when a command fails.
  if (await readToken(id).catch(() => '') !== token) throw Error('Couldn’t save the token in your Keychain.');
}

async function readToken(id: string) {
  const { stdout } = await exec('security', ['find-generic-password', '-s', 'Mobber', '-a', id, '-w']);
  return stdout.replace(/\n$/, '');
}

export async function removeSource(id: unknown) {
  const source = load().find(s => s.id === id);
  if (!source) return;
  save(load().filter(s => s.id !== id));
  if (source.kind === 'mcp' && source.auth === 'token') {
    // Exit code 44 means there is no such item.
    await exec('security', ['delete-generic-password', '-s', 'Mobber', '-a', source.id])
      .catch(error => { if (error.code !== 44) throw Error('Removed ' + source.name + ', but its token is still in your Keychain under Mobber.'); });
  }
}

const wellKnown = [{ name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/' }];

// Read names and addresses only. The Claude files can also hold credentials.
export async function claudeServers(signal: AbortSignal): Promise<ClaudeServer[]> {
  const found: ClaudeServer[] = [];
  const add = (name: string, address: unknown, connector = false, signedIn = false) => {
    let url: string;
    // An address can hold a credential. The browser must not see one that Mobber would refuse.
    try { url = serverUrl(address); } catch { return; }
    if (!found.some(s => s.url === url)) found.push({ name, url, connector, signedIn });
  };
  for (const s of await connectServers([], signal)) add(s.name.replace(/^claude\.ai /, ''), s.config?.url, true, s.status === 'connected');
  try {
    const config = JSON.parse(readFileSync(join(process.env.CLAUDE_CONFIG_DIR ?? homedir(), '.claude.json'), 'utf8'));
    for (const [name, server] of Object.entries<{ url?: unknown }>(config.mcpServers ?? {})) add(name, server?.url);
  } catch { /* The connectors above and a pasted address still work. */ }
  for (const { name, url } of wellKnown) add(name, url);
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

// Keep a checked connection here until the operator chooses its tools. The token never returns to the browser.
const checked = new Map<string, Omit<ServerSource, 'id' | 'tools' | 'kind'> & { token?: string; tools: Tool[] }>();

export function serverUrl(value: unknown) {
  if (typeof value !== 'string' || !URL.canParse(value)) throw Error('Enter the full address of the server.');
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw Error('Use an https address, so nobody can read the token on the way.');
  // The query can also carry a credential, and the address is saved in a plain file.
  if (url.username || url.password || url.search || url.hash || url.href.includes('*')) throw Error('Leave credentials and options out of the address.');
  // Claude compares addresses as text, so keep the original spelling.
  return value.trim();
}

export async function checkServer(input: { name?: unknown; url?: unknown; auth?: unknown; token?: unknown }, signal: AbortSignal) {
  const url = serverUrl(input.url);
  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 60) : new URL(url).host;
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  if (token && !/^[\x21-\x7e]{1,4096}$/.test(token)) throw Error('That token has characters a token can’t contain.');
  const auth: Auth = input.auth === 'claude' ? 'claude' : token ? 'token' : 'none';
  const config: ServerConfig = { server: 'mobber_check', url, token: token || undefined, claude: auth === 'claude' };
  const [status] = await connectServers([config], signal);
  if (status?.status !== 'connected') {
    throw Error(auth === 'claude' ? 'Claude isn’t signed in to this server. Connect it in Claude, then retry.'
      : token ? 'The server didn’t accept that token.' : 'The server didn’t connect. It may need a token.');
  }
  // Claude splits its list of allowed tools on commas and spaces. Such a name could allow another server's tool.
  const tools = (status.tools ?? []).filter(t => /^[\w.-]{1,128}$/.test(t.name)).map(t => ({ name: t.name, kind: toolKind(t.annotations) }));
  if (!tools.length) throw Error('The server connected, but it offers no tools that Claude can use.');
  const id = crypto.randomUUID();
  checked.clear();
  checked.set(id, { name, url, auth, token, tools, server: auth === 'claude' ? status.name : '' });
  return { check: id, tools };
}

export async function addServer(input: { check?: unknown; tools?: unknown }) {
  const found = checked.get(String(input.check));
  if (!found) throw Error('Connect to the server again.');
  const names = Array.isArray(input.tools) ? input.tools : [];
  const tools = found.tools.filter(t => names.includes(t.name));
  if (!tools.length || tools.length !== new Set(names).size) throw Error('Choose at least one tool.');
  if (tools.some(t => t.kind === 'change')) throw Error('A source can only read. Leave out tools that make changes.');
  const { token, auth, url, server } = found;
  const id = crypto.randomUUID();
  if (token) await storeToken(id, token);
  checked.delete(String(input.check));
  const sources = load();
  sources.push({ id, kind: 'mcp', name: uniqueName(found.name, sources), server: server || 'source_' + id.slice(0, 8),
    url, auth, tools: tools.map(t => t.name) });
  save(sources);
  return id;
}

// Claude reads these rules as gitignore patterns.
function rule(path: string, folder = false) {
  return 'Read(/' + path.replace(/[\\*?[\]{}()!]/g, '\\$&') + (folder ? '/**' : '') + ')';
}

// Block what Git ignores in this folder and in every repo inside it.
export async function blockedRules(folder: string, signal?: AbortSignal) {
  const base = rule(folder, true).slice(0, -4);
  const rules = [base + '/**/.[eE][nN][vV]*)', base + '/**/.git)', base + '/**/.git/**)'];
  const blocked = new Set<string>();
  // An ambient Git setting could point at another repo. A repo's own config could start a program.
  const { GIT_DIR: _dir, GIT_WORK_TREE: _tree, GIT_INDEX_FILE: _index, ...env } = process.env;
  const git = (dir: string, ...args: string[]) =>
    exec('git', ['-C', dir, '-c', 'core.fsmonitor=false', ...args], { env, signal, maxBuffer: 2 ** 27 });
  async function ignored(dir: string) {
    const { stdout } = await git(dir, 'ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory')
      .catch(() => { throw Error('Couldn’t work out which files Git ignores in ' + shortPath(dir) + '. Nothing was sent.'); });
    for (const name of stdout.split('\0').filter(Boolean)) {
      const path = join(dir, name).replace(/\/$/, '');
      blocked.add(path.normalize('NFC'));
      // Git reports an accent as one character, but the disk can store it as two.
      for (const form of new Set([path, path.normalize('NFD'), path.normalize('NFC')])) rules.push(rule(form, name.endsWith('/')));
    }
  }
  let parent = dirname(folder);
  while (parent !== dirname(parent) && !existsSync(join(parent, '.git'))) parent = dirname(parent);
  const nested = existsSync(join(parent, '.git')) && !existsSync(join(folder, '.git'));
  // If the operator picked an ignored folder, its outer repo's rules would hide all of it.
  if (nested && await git(folder, 'check-ignore', '-q', folder).then(() => false, () => true)) await ignored(folder);
  const queue = [folder];
  for (let seen = 0; queue.length; seen++) {
    signal?.throwIfAborted();
    if (seen > maxFolders) throw Error(shortPath(folder) + ' has too many folders to check. Choose a smaller one.');
    const dir = queue.pop()!;
    // Claude runs as the same user, so it cannot open these either.
    const entries = await readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (['EACCES', 'EPERM', 'ENOENT'].includes(error.code ?? '')) return [];
      throw error;
    });
    if (entries.some(e => e.name === '.git')) await ignored(dir);
    for (const e of entries) {
      const path = join(dir, e.name);
      if (e.isDirectory() && e.name !== '.git' && !blocked.has(path.normalize('NFC'))) queue.push(path);
    }
  }
  return rules;
}

export interface Launch {
  cwd: string;
  args: string[];
  servers: (ServerConfig & { source: string; tools: string[] })[];
  names: string[];
  kinds: { files: boolean; servers: boolean };
  briefing: string;
  missing: string[];
  origin: (path: string) => Origin | undefined;
  clean: () => void;
}

export async function prepareSources(ids: string[], signal: AbortSignal): Promise<Launch | undefined> {
  const saved = load().filter(s => ids.includes(s.id));
  const gone = (s: Saved) => s.kind !== 'mcp' && !existsSync(s.path);
  const missing = saved.filter(gone).map(s => s.name);
  const sources = saved.filter(s => !gone(s));
  if (!sources.length) return;
  signal.throwIfAborted();
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'mobber-')));
  const clean = () => rmSync(folder, { recursive: true, force: true });
  // Quitting aborts too, and there may be no time for later work.
  signal.addEventListener('abort', clean, { once: true });
  try {
    // Start Claude in an empty folder, because it can also read the folder it starts in.
    const cwd = join(root, 'claude');
    await mkdir(cwd, { recursive: true });
    const roots: { path: string; source: PathSource }[] = [];
    const deny: string[] = [];
    const servers: Launch['servers'] = [];
    for (const source of sources) {
      if (source.kind === 'mcp') {
        const token = source.auth === 'token' ? await readToken(source.id)
          .catch(() => { throw Error('Couldn’t read the token for ' + source.name + ' from your Keychain. Add the source again.'); }) : undefined;
        servers.push({ source: source.name, server: source.server, url: source.url, token, claude: source.auth === 'claude', tools: source.tools });
        continue;
      }
      let path = await realpath(source.path);
      if (source.kind === 'folder') deny.push(...await blockedRules(path, signal));
      else {
        // Claude can only be limited to folders. Copy one file so it cannot read the files beside it.
        path = join(folder, 'files', String(roots.length));
        await mkdir(path, { recursive: true });
        await copyFile(source.path, join(path, basename(source.path)), constants.COPYFILE_FICLONE);
      }
      roots.push({ path, source });
    }
    const settings = join(folder, 'settings.json');
    await writeFile(settings, JSON.stringify({
      permissions: { deny }, ...(servers.length ? { allowedMcpServers: servers.map(s => ({ serverUrl: s.url })) } : {}),
    }), { mode: 0o600 });
    // ToolSearch keeps hundreds of tool descriptions out of every request.
    const tools = [...(roots.length ? ['Read', 'Grep', 'Glob'] : []), ...(servers.length ? ['ToolSearch'] : [])];
    const allowed = [...tools, ...servers.flatMap(s => s.tools.map(t => toolPrefix(s.server) + t))];
    return {
      cwd, servers, missing, clean, names: sources.map(s => s.name),
      kinds: { files: !!roots.length, servers: !!servers.length },
      args: ['--settings', settings, '--tools', tools.join(','), '--allowedTools', allowed.join(','),
        ...roots.flatMap(r => ['--add-dir', r.path])],
      briefing: [
        ...roots.map(({ path, source }) => '- ' + JSON.stringify(source.name) + (source.kind === 'file'
          ? ': the file ' + JSON.stringify(join(path, basename(source.path))) : ': the folder ' + JSON.stringify(path))),
        ...servers.map(s => '- ' + JSON.stringify(s.source) + ': tools that start with ' + toolPrefix(s.server)),
      ].join('\n'),
      origin(path) {
        const match = roots.filter(r => path === r.path || path.startsWith(r.path + '/')).sort((a, b) => b.path.length - a.path.length)[0];
        if (!match || !statSync(path, { throwIfNoEntry: false })?.isFile()) return;
        const { source } = match;
        return { source: source.name, location: source.kind === 'file' ? source.name : relative(match.path, path) };
      },
    };
  } catch (error) {
    clean();
    throw error;
  }
}

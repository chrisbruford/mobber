import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import { applyCorrection, editTurn, type Session } from './session';
import { buildCheck, canOffer, choices, learn, manualPair, type Candidate, type Rule } from './corrections';

const key = 'mobber.dictionaries.v1';
export function useCorrections(session: Session, pending: Ref<number>) {
  const books = ref<{name:string; rules:Rule[]}[]>(JSON.parse(localStorage.getItem(key) || '[]'));
  const storageError = ref(false);
  watch(books, () => {
    try {
      localStorage.setItem(key,JSON.stringify(books.value));
      storageError.value = false;
    } catch { storageError.value = true; }
  },{deep:true});

  function settings() {
    session.corrections ??= {};
    return session.corrections;
  }
  const enabled = computed({
    get:() => !!session.corrections?.enabled,
    set:(value:boolean) => { settings().enabled = value; },
  });
  const scope = computed(() => session.corrections?.book ?? '');
  const shared = computed(() => books.value.find(b => b.name === scope.value));
  const dictionary = () => shared.value?.rules ?? (settings().rules ??= []);
  const rules = computed(() => [...(session.corrections?.rules ?? []), ...(shared.value?.rules ?? [])]);
  const entries = computed(() => shared.value?.rules ?? session.corrections?.rules ?? []);
  const queue = computed(() => (session.corrections?.queue ?? []).filter(c => canOffer(session,c,rules.value)));
  const message = ref('');
  const undo = ref<() => void>();
  const checking = ref(false);
  const status = ref<'ready'|'pressure'|'unavailable'|'busy'>('ready');
  const duration = ref(0);
  const owner = crypto.randomUUID();
  const headers = { 'X-Session':owner, 'X-Mobber':'1', 'Content-Type':'application/json' };
  let request: AbortController | undefined;
  let used = false;
  let waitingForSpeech = false;

  function stop() {
    waitingForSpeech = false;
    request?.abort();
    request = undefined;
    checking.value = false;
    if (used) void fetch('/corrections/stop',{method:'POST',headers,keepalive:true}).catch(() => {});
    used = false;
  }
  function changeScope(name: string) {
    if (name && !books.value.some(b => b.name === name)) books.value.push({name,rules:[]});
    settings().book = name;
    resetReview();
  }
  function resetReview() {
    stop();
    undo.value = undefined;
    settings().queue = [];
    settings().checked = 0;
    message.value = '';
  }
  function changeRule(rule: Rule | undefined, index?: number) {
    if (index !== undefined) dictionary().splice(index,1);
    if (rule) learn(dictionary(),rule);
    stop();
    undo.value = undefined;
    settings().queue = queue.value;
    settings().checked = 0;
    message.value = 'Dictionary updated.';
  }
  function manual(before: string, after: string) {
    undo.value = undefined;
    const pair = manualPair(before,after);
    if (enabled.value && pair) learn(dictionary(),pair);
  }
  function decide(item: Candidate, action:'accept'|'dismiss'|'protect'|'never', replacement = item.to) {
    if (!canOffer(session,item,rules.value)) return false;
    const prefs = settings();
    const turn = session.turns[item.line-1]!;
    const previous = dictionary().map(r => ({...r}));
    const pendingBefore = [...queue.value];
    const oldOriginal = turn.original;
    if (action === 'accept') {
      if (!applyCorrection(session,item,rules.value,replacement)) return false;
      learn(dictionary(),{kind:'prefer',from:item.from,to:replacement});
    } else if (action === 'dismiss') {
      (prefs.dismissed ??= []).push(item);
    } else {
      learn(dictionary(),{kind:action,from:item.from,to:action === 'protect' ? '' : item.to});
    }
    const after = turn.text;
    prefs.queue = queue.value;
    undo.value = () => {
      undo.value = undefined;
      if (turn.text !== after) {
        message.value = 'This line has changed. Undo is no longer available.';
        return;
      }
      if (action === 'accept') {
        editTurn(turn,item.target);
        turn.original = oldOriginal;
      }
      if (action === 'dismiss') prefs.dismissed?.pop();
      else dictionary().splice(0,dictionary().length,...previous);
      const extra = queue.value.filter(c => !pendingBefore.some(p => p.line === c.line));
      prefs.queue = [...pendingBefore,...extra];
      message.value = 'Review undone.';
    };
    message.value = action === 'accept' ? 'Correction saved.' : action === 'dismiss' ? 'Dismissed for this line.' : 'Dictionary updated.';
    return true;
  }

  async function check(force = false) {
    if (!enabled.value || checking.value) return;
    if (pending.value) {
      waitingForSpeech = true;
      return;
    }
    const prefs = settings();
    const through = session.turns.length;
    const checked = force ? 0 : prefs.checked ?? 0;
    if (checked >= through) return;
    const snapshot = buildCheck(session,rules.value,checked);
    message.value = '';
    if (!snapshot.options.length) {
      prefs.checked = through;
      message.value = 'No matching terms in recent speech.';
      return;
    }
    checking.value = true;
    used = true;
    const job = request = new AbortController();
    try {
      const needed = new Set(snapshot.options.flatMap(c => [c.line,c.source]));
      const res = await fetch('/corrections',{method:'POST',headers,signal:job.signal,body:JSON.stringify({
        lines:snapshot.lines.filter(l => needed.has(l.id)),
        options:snapshot.options.map(({line,from,to,source}) => ({line,from,to,source})),
      })});
      if (!res.ok) throw Error();
      const result = await res.json();
      if (job !== request) return;
      if (!['busy','pressure','ready','unavailable'].includes(result?.state)) throw Error();
      status.value = result.state;
      if (!Array.isArray(result.ids)) return;
      duration.value = result.ms;
      const next = [...queue.value];
      for (const c of choices(snapshot,result.ids)) {
        if (!next.some(q => q.line === c.line) && canOffer(session,c,rules.value)) next.push(c);
      }
      prefs.queue = next;
      prefs.checked = through;
      if (!next.length) message.value = 'No corrections suggested.';
    } catch {
      if (job === request) status.value = 'unavailable';
    } finally {
      if (job === request) {
        request = undefined;
        checking.value = false;
      }
    }
  }

  watch(enabled,(on,_,cleanup) => {
    status.value = 'ready';
    message.value = '';
    if (!on) return;
    const timer = window.setInterval(() => { if (status.value !== 'unavailable') void check(); },60000);
    cleanup(() => { clearInterval(timer); stop(); });
  },{immediate:true,flush:'sync'});
  watch(pending,n => {
    if (n > 1 && checking.value) {
      stop();
      waitingForSpeech = true;
    }
    if (!n && waitingForSpeech) {
      waitingForSpeech = false;
      void check();
    }
  });
  onMounted(() => window.addEventListener('pagehide',stop));
  onBeforeUnmount(() => window.removeEventListener('pagehide',stop));

  return {enabled,queue,status,checking,duration,check,decide,manual,message,undo,
    books,scope,entries,changeScope,changeRule,storageError};
}

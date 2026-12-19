import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import { defaultModel, isClaudeModel, type CorrectionModel } from './models';
import { models } from './useModels';
import { applyCorrection, editTurn, type Session } from './session';
import { canOffer, finishCheck, learn, nextCheck, scheduleLookback, type Candidate, type Rule } from './corrections';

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
  // Remember the model, never an invitation to send future speech to Claude.
  const recurringClaude = ref(false);
  const model = computed({
    get:() => session.corrections?.model ?? defaultModel,
    set:(value:CorrectionModel) => {
      if (value === model.value) return;
      stop();
      recurringClaude.value = false;
      settings().enabled = false;
      settings().model = value;
      duration.value = 0;
      status.value = 'ready';
      message.value = '';
    },
  });
  const remote = computed(() => isClaudeModel(model.value));
  const available = computed(() => models[remote.value ? 'claude' : 'local']?.includes(model.value));
  const enabled = computed({
    get:() => remote.value ? recurringClaude.value : !!session.corrections?.enabled,
    set:(value:boolean) => {
      if (remote.value) recurringClaude.value = value;
      else settings().enabled = value;
    },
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
    recurringClaude.value = false;
    settings().book = name;
    resetReview();
  }
  function resetReview() {
    stop();
    undo.value = undefined;
    settings().queue = [];
    settings().lookbacks = [];
    settings().checked = 0;
    message.value = '';
  }
  function remember(rule: Rule, through: number) {
    if (learn(dictionary(),rule) && enabled.value) scheduleLookback(settings(),rule,through,rules.value);
  }
  function changeRule(rule: Rule | undefined, index?: number) {
    if (index !== undefined) dictionary().splice(index,1);
    if (rule) remember(rule,session.turns.length);
    stop();
    undo.value = undefined;
    settings().queue = queue.value;
    settings().checked = 0;
    message.value = 'Dictionary updated.';
  }
  function decide(item: Candidate, action:'accept'|'dismiss'|'protect'|'never', replacement = item.to, selected?: number[]) {
    if (!canOffer(session,item,rules.value)) return false;
    const prefs = settings();
    const turn = session.turns[item.line-1]!;
    const previousLookbacks = prefs.lookbacks?.map(p => ({...p}));
    const previous = dictionary().map(r => ({...r}));
    const pendingBefore = [...queue.value];
    const oldOriginal = turn.original;
    if (action === 'accept') {
      if (!applyCorrection(session,item,rules.value,replacement,selected)) return false;
      remember({kind:'prefer',from:item.from,to:replacement},item.line-1);
    } else if (action === 'dismiss') {
      (prefs.dismissed ??= []).push(item);
    } else {
      remember({kind:action,from:item.from,to:action === 'protect' ? '' : item.to},item.line-1);
    }
    const after = turn.text;
    prefs.queue = queue.value;
    undo.value = () => {
      undo.value = undefined;
      if (turn.text !== after) {
        message.value = 'This line has changed. Undo is no longer available.';
        return;
      }
      stop();
      prefs.lookbacks = previousLookbacks;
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
    if (!available.value || (!enabled.value && !force) || checking.value) return;
    if (pending.value) {
      waitingForSpeech = true;
      return;
    }
    const job = request = new AbortController();
    try {
      for (const historical of [false,true]) {
        if (pending.value || job !== request) break;
        // A one-off question covers recent speech only, even if local lookbacks are pending.
        if (historical && force && (remote.value || !enabled.value)) break;
        const plan = nextCheck(session,rules.value,historical,force);
        if (!plan) continue;
        checking.value = true;
        used = true;
        message.value = '';
        const res = await fetch(remote.value ? '/corrections/claude' : '/corrections',{
          method:'POST',headers:{...headers,'X-Model':model.value},signal:job.signal,
          body:JSON.stringify(plan.snapshot)});
        if (!res.ok) throw Error();
        const result = await res.json();
        if (job !== request) return;
        if (!['busy','pressure','ready','unavailable'].includes(result?.state)) throw Error();
        status.value = result.state;
        if (!Array.isArray(result.proposals)) {
          if (result.state === 'ready') throw Error();
          return;
        }
        duration.value = result.ms;
        finishCheck(session,rules.value,plan,result.proposals);
        if (!queue.value.length) message.value = 'No corrections suggested.';
        if (result.state !== 'ready') break;
      }
    } catch {
      if (job === request) status.value = 'unavailable';
    } finally {
      if (job === request) {
        request = undefined;
        checking.value = false;
        if (!enabled.value && !remote.value) stop();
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
  function leave() {
    recurringClaude.value = false;
    stop();
  }
  onMounted(() => window.addEventListener('pagehide',leave));
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide',leave);
    leave();
  });

  return {enabled,model,remote,available,queue,status,checking,duration,check,stop,decide,message,undo,
    books,scope,entries,changeScope,changeRule,storageError};
}

import { shallowReactive } from 'vue';

export const models = shallowReactive<{local?:string[]; claude?:string[]}>({});

async function load(provider: keyof typeof models) {
  try {
    const res = await fetch('/models/' + provider,{method:'POST',headers:{'X-Mobber':'1'}});
    if (res.ok) models[provider] = await res.json();
  } catch { /* Keep the last list if the server is restarting. */ }
  models[provider] ??= [];
}

export function refreshModels() {
  void load('local');
  void load('claude');
}

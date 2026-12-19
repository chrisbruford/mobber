import { ref, shallowReactive } from 'vue';
import { modelName } from './models';

export const claudeDefaultLabel = ref('Default');
export const models = shallowReactive<{local?:string[]; claude?:string[]}>({});

async function load(provider: keyof typeof models) {
  try {
    const res = await fetch('/models/' + provider,{method:'POST',headers:{'X-Mobber':'1'}});
    if (res.ok) {
      const ids: string[] = await res.json();
      models[provider] = ids;
      if (provider === 'claude') {
        const id = res.headers.get('X-Default-Model');
        claudeDefaultLabel.value = id && ids.includes(id) ? 'Default (' + modelName(id).split(' ')[0] + ')' : 'Default';
      }
    }
  } catch { /* Keep the last list if the server is restarting. */ }
  models[provider] ??= [];
}

export function refreshModels() {
  void load('local');
  void load('claude');
}

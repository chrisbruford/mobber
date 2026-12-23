import { ref } from 'vue';
import type { LinkedSource } from './linked';
import type { Session } from './session';

// The saved list belongs to this Mac. Each session only keeps the IDs that are on.
export const saved = ref<LinkedSource[]>([]);

export async function ask<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/sources' + path, { method: 'POST', headers: { 'X-Mobber': '1' }, body: body && JSON.stringify(body), signal });
  const reply = await res.json();
  if (!res.ok) throw Error(reply.error);
  return reply;
}

export async function updateSources(path = '', body?: object, signal?: AbortSignal) {
  const reply = await ask<{ added: string[]; sources: LinkedSource[] }>(path, body, signal);
  saved.value = reply.sources;
  return reply.added;
}

export function linkedTo(s: Session) {
  return saved.value.filter(source => !source.missing && s.linked?.includes(source.id));
}

export function setLinked(s: Session, id: string, on: boolean) {
  s.linked = [...(s.linked ?? []).filter(other => other !== id), ...(on ? [id] : [])];
}

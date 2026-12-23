<script setup lang="ts">
import { computed } from 'vue';
import { ChevronRight, FileCode, FileText, MessageSquare, SquareCheck } from '@lucide/vue';
import { referenceParts, type Reference } from './linked';
import { speakerName, timestamp, type Session } from './session';

const props = defineProps<{ session: Session; lines?: number[]; references?: Reference[] }>();
const rows = computed(() => [
  ...(props.lines ?? []).flatMap(n => {
    const turn = props.session.turns[n - 1];
    return turn ? [{ icon: MessageSquare, title: speakerName(props.session, turn), where: 'Transcript #' + n + ' · ' + timestamp(turn.time), quote: turn.text }] : [];
  }),
  ...(props.references ?? []).map(r => ({
    icon: !r.item ? FileCode : /[-#]\d+$/.test(r.location) ? SquareCheck : FileText,
    ...referenceParts(r), quote: r.quote, code: r.lines, line: r.line,
  })),
]);
</script>

<template>
  <details v-if="rows.length" class="sources">
    <summary><ChevronRight />Sources ({{ rows.length }})</summary>
    <ul>
      <li v-for="(row, i) in rows" :key="i">
        <component :is="row.icon" aria-hidden="true" />
        <div>
          <strong>{{ row.title }}</strong>
          <small>{{ row.where }}</small>
          <pre v-if="'code' in row && row.code?.length"><span v-for="[n, text] in row.code" :key="n" :class="{ cited: n === row.line }"><i aria-hidden="true">{{ n }}</i>{{ text }}
</span></pre>
          <blockquote v-else-if="row.quote">“{{ row.quote }}”</blockquote>
        </div>
      </li>
    </ul>
  </details>
</template>

<style scoped>
.sources { margin-top: 6px; font-size: 13px; line-height: 1.45 }
summary { display: flex; align-items: center; gap: 4px; width: fit-content; min-height: 32px; margin-left: -4px; color: var(--purple); font-weight: 570; cursor: pointer; list-style: none }
summary::-webkit-details-marker { display: none }
summary:hover { text-decoration: underline }
svg { width: 16px; height: 16px; flex: none; stroke-width: 1.85 }
[open] > summary svg { transform: rotate(90deg) }
ul { list-style: none; margin: 0; padding: 0 }
li { display: flex; gap: 10px; padding: 8px 0 }
li > svg { margin-top: 2px; color: var(--muted) }
li > div { flex: 1; min-width: 0; overflow-wrap: anywhere }
strong, small { display: block }
strong { font-size: 13.5px; font-weight: 600 }
small { font-size: 12.5px }
blockquote { margin: 5px 0 0; color: #48516a; font-size: 13.5px; line-height: 1.5; white-space: pre-wrap }
pre { margin: 7px 0 0; padding: 8px 0; background: #f3f4f9; border-radius: 8px; font-size: 12px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere }
pre span { display: block; padding: 0 12px 0 46px; text-indent: -34px; min-height: 1.65em }
pre i { display: inline-block; width: 34px; text-indent: 0; color: var(--muted); font-style: normal; user-select: none }
.cited { background: #fff3cf }
</style>

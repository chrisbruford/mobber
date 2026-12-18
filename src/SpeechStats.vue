<script setup lang="ts">
import { computed, ref } from 'vue';
import { Activity, X } from '@lucide/vue';
import { formatFactor, p95Factor, recentBatches, trends, type Batch } from './diagnostics';
import { timestamp } from './session';

const props = defineProps<{
  batches: Batch[]; seconds: number; pending: number; engine: string; residentBytes?: number;
}>();
const open = ref(false);
const recent = computed(() => recentBatches(props.batches, props.seconds));
const latest = computed(() => recent.value.at(-1));
const p95 = computed(() => p95Factor(recent.value));
const charts = computed(() => trends(recent.value));
</script>

<template>
  <Teleport to="body">
    <button class="geeks" :class="{ open }" popovertarget="speech-stats" aria-label="Geeks" title="Speech diagnostics">
      <Activity aria-hidden="true" />Geeks
    </button>
  </Teleport>
  <section id="speech-stats" popover aria-label="Speech diagnostics"
    @toggle="open = ($event.target as HTMLElement).matches(':popover-open')">
    <div class="row">
      <h2>Speech diagnostics</h2>
      <button class="icon" popovertarget="speech-stats" popovertargetaction="hide" aria-label="Close diagnostics"><X /></button>
    </div>
    <template v-if="open">
      <div class="summary">
        <div class="row">
          <div><strong :class="{ slow: latest && latest.factor >= 1 }">{{ formatFactor(latest?.factor) }}</strong>Last batch</div>
          <div title="95th percentile over the last 30 minutes of recording">
            <strong :class="{ slow: p95 !== undefined && p95 >= 1 }">{{ formatFactor(p95) }}</strong>P95 · 30 min
          </div>
          <span :class="{ slow: pending > 1 }">{{ pending }} pending</span>
        </div>
        <p>{{ latest ? 'Real-time factor below 1× means faster than playback.' : 'Waiting for a completed speech batch.' }}</p>
      </div>
      <dl>
        <div><dt>Batch audio</dt><dd>{{ latest ? latest.audio.toFixed(2) + ' s' : '—' }}</dd></div>
        <div><dt>Processing</dt><dd>{{ latest ? latest.processing.toFixed(2) + ' s' : '—' }}</dd></div>
        <div><dt>Queue wait</dt><dd>{{ latest ? latest.wait.toFixed(2) + ' s' : '—' }}</dd></div>
        <div><dt>Session time</dt><dd>{{ timestamp(seconds) }}</dd></div>
        <div><dt>Worker memory</dt><dd>{{ residentBytes ? (residentBytes / 2 ** 30).toFixed(2) + ' GiB' : '—' }}</dd></div>
        <div><dt>Last engine</dt><dd>{{ engine || '—' }}</dd></div>
      </dl>
      <div class="row history">
        <b>Last 30 min of recording</b>
        <small>{{ recent.length }} {{ recent.length === 1 ? 'batch' : 'batches' }}</small>
      </div>
      <div v-for="chart in charts" :key="chart.label" class="trend">
        {{ chart.label }}
        <svg aria-hidden="true" :viewBox="'0 0 ' + Math.max(30, recent.length) * 4 + ' 30'" preserveAspectRatio="none">
          <line v-for="(height, i) in chart.heights" :key="i" :x1="i * 4 + 2" :x2="i * 4 + 2" y1="30" :y2="28 - height * 28" />
        </svg>
        <span>{{ latest ? 'Peak ' + chart.peak : '—' }}</span>
      </div>
    </template>
  </section>
</template>

<style scoped>
.geeks, #speech-stats {
  --edge: clamp(12px, 2.5vw, 24px);
  position: fixed; inset: auto var(--edge) 12px auto;
}
.geeks {
  z-index: 1; min-height: 36px; padding: 7px 14px; gap: 7px;
  background: white; border: 1px solid var(--line); border-radius: 24px;
  box-shadow: 0 3px 12px #1619361a; font-size: 13px;
}
.geeks svg { color: var(--purple) }
button.geeks.open { background: var(--ink); color: white }
.geeks.open svg { color: #7de7d0 }
#speech-stats {
  bottom: 58px; margin: 0; width: min(460px, 100vw - 2 * var(--edge));
  max-height: calc(100dvh - 70px); overflow: auto;
  padding: 18px 22px 22px; border-radius: 16px; border: 1px solid var(--line);
  color: var(--ink); box-shadow: 0 12px 40px #16193626; font-size: 14px; font-variant-numeric: tabular-nums;
}
.summary { margin-top: 12px; background: #222944; color: white; padding: 15px 18px; border-radius: 12px }
.summary .row { display: grid; grid-template-columns: 1fr 1fr auto }
.summary strong { display: block; font-size: 28px; color: #7de7d0; letter-spacing: -1px }
.summary span { padding: 5px 10px; background: #394261; border-radius: 20px; font-size: 13px }
.summary .slow { color: #ffda8b }
.summary p { color: #c1c7e3; font-size: 13px; margin-top: 10px }
dl { display: grid; grid-template-columns: 1fr 1fr 1.3fr; gap: 18px 10px; margin: 20px 0 }
dt { font-size: 13px; color: var(--muted) }
dd { margin: 4px 0 0; font-weight: 600; overflow-wrap: anywhere }
.history { border-top: 1px solid var(--line); padding-top: 16px }
.trend { display: grid; grid-template-columns: 95px 1fr 90px; align-items: center; gap: 10px; margin-top: 12px; font-size: 13px }
.trend svg { width: 100%; height: 30px; background: #f4f5fa; stroke: var(--purple); stroke-width: 3 }
.trend span { text-align: right; color: var(--muted) }
/* Leave recording and local correction controls visible on short laptop screens. */
@media (min-width: 901px) and (max-height: 850px) {
  #speech-stats { padding-block: 12px 16px; max-height: min(100dvh - 70px, max(240px, 100dvh - 360px)) }
  .summary { margin-top: 8px; padding-block: 12px }
  dl { margin-block: 14px; row-gap: 12px }
}
@media (max-width: 440px) {
  .summary strong { font-size: 22px }
  .summary p { min-height: 3.1em }
  dl { grid-template-columns: 1fr 1fr }
  .trend { grid-template-columns: 88px 1fr 76px; gap: 5px }
}
@media (max-width: 370px) {
  .summary .row { grid-template-columns: 1fr 1fr }
  .summary span { grid-column: 1 / -1; justify-self: start }
}
</style>

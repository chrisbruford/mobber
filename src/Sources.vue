<script setup lang="ts">
import { speakerName, timestamp, type Session } from './session';

defineProps<{ session: Session; lines: number[] }>();
</script>

<template>
  <details v-if="lines.length" class="sources">
    <summary>Transcript {{ lines.map(n => '#' + n).join(', ') }}</summary>
    <template v-for="n in lines" :key="n">
      <blockquote v-if="session.turns[n-1]">
        <strong>#{{ n }} {{ speakerName(session, session.turns[n-1]!) }}</strong>
        <time>{{ timestamp(session.turns[n-1]!.time) }}</time>
        <p>{{ session.turns[n-1]!.text }}</p>
      </blockquote>
    </template>
  </details>
</template>

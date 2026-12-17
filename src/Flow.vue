<script setup lang="ts">
import { Box, Boxes, Waypoints } from '@lucide/vue';

defineProps<{ steps: string[][] }>();
</script>

<template>
  <div class="flow" role="img" :aria-label="steps.map(row => row.join(', ')).join(' to ')">
    <div v-for="(nodes, i) in steps" :key="i" class="flow-row" :class="{ branch: nodes.length > 1 }">
      <div v-for="(node, j) in nodes" :key="j" class="station">
        <div class="node">
          <Box v-if="i === 0" /><Boxes v-else-if="i === steps.length-1" /><Waypoints v-else />
          {{ node }}
        </div>
      </div>
    </div>
  </div>
</template>

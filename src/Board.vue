<script setup lang="ts">
import { Check, CircleHelp, GitFork, MessageCircle, Pencil, Plus, Presentation, Route, TriangleAlert } from '@lucide/vue';
import Flow from './Flow.vue';
import type { Board } from './board';
import type { Section } from './design';

defineProps<{ board: Board; operator?: boolean; reviewing?: boolean; canOpenExample?: boolean }>();
const emit = defineEmits<{ topic: []; edit: [section: Section]; decide: []; example: [] }>();
const groups = [
  { key: 'decisions', title: 'Agreed decisions', icon: Check, action: 'Record decision', empty: 'No decisions agreed yet' },
  { key: 'questions', title: 'Open questions', icon: CircleHelp, action: 'Add question', empty: 'No questions raised yet' },
  { key: 'risks', title: 'Risks', icon: TriangleAlert, action: 'Add risk', empty: 'No risks identified yet' },
] as const;
</script>

<template>
  <section class="board" aria-label="Room board">
    <div class="proposal">
      <div class="board-label">
        <h2><GitFork />{{ board.heading }}</h2>
        <span v-if="board.version">v{{ board.version }}</span>
        <button v-if="operator" :disabled="reviewing" class="text" @click="emit('edit', 'architecture')">
          <Pencil v-if="board.flow"/><Plus v-else/>{{ board.flow ? 'Edit flow' : 'Add flow' }}
        </button>
      </div>
      <Flow v-if="board.flow" :steps="board.flow" />
      <div v-else-if="board.proposal.length" class="proposal-text">
        <p v-for="(point, i) in board.proposal" :key="i">{{ point }}</p>
      </div>
      <div v-else class="board-start">
        <Route />
        <h3>What are we designing?</h3>
        <template v-if="operator">
          <button class="primary" :disabled="reviewing" @click="emit('edit', 'problem')"><Plus />Describe the problem</button>
          <button v-if="canOpenExample" class="text" @click="emit('example')"><Presentation />Open example board</button>
        </template>
      </div>
    </div>
    <div class="board-notes">
      <section v-for="group in groups" :key="group.key" :class="'notes-' + group.key">
        <div class="board-label">
          <h2>{{ group.title }}</h2>
          <small v-if="board[group.key].length > 2">+{{ board[group.key].length - 2 }} more</small>
          <button v-if="operator" :disabled="reviewing" class="icon" :aria-label="group.action" :title="group.action"
            @click="group.key === 'decisions' ? emit('decide') : emit('edit', group.key)"><Plus /></button>
        </div>
        <p v-if="!board[group.key].length" class="unfilled">{{ group.empty }}</p>
        <ul v-else>
          <li v-for="(point, i) in board[group.key].slice(0, 2)" :key="i">
            <component :is="group.icon" /><span>{{ point }}</span>
          </li>
        </ul>
      </section>
    </div>
    <div class="discussing">
      <MessageCircle />
      <div>
        <strong>Discussing now</strong>
        <p>{{ board.topic || (operator ? 'Set the question for the room' : 'Open discussion') }}</p>
      </div>
      <button v-if="operator" class="icon" aria-label="Edit discussion topic" title="Edit discussion topic" @click="emit('topic')"><Pencil /></button>
    </div>
  </section>
</template>

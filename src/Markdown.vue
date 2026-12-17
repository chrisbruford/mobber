<script setup lang="ts">
import MarkdownIt from 'markdown-it';

defineProps<{ text: string }>();
const md = new MarkdownIt({ html: false, breaks: true }).disable(['link', 'image', 'autolink']);
</script>

<template>
  <div class="markdown" v-html="md.render(text)" />
</template>

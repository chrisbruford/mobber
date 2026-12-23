<script setup lang="ts">
import MarkdownIt from 'markdown-it';

defineProps<{ text: string }>();
const md = new MarkdownIt({ html: false, breaks: true }).disable(['link', 'image', 'autolink']);
// Evidence sits on its own line under a point. Mark it, so that the projector can keep it small.
const render = (text: string) => md.render(text).replace(/(<p>|<br>\n)((?:Transcript|Sources): .*?)(?=<br>|<\/p>|<\/li>|\n)/g, '$1<small>$2</small>');
</script>

<template>
  <div class="markdown" v-html="render(text)" />
</template>

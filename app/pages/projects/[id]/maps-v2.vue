<script setup lang="ts">
definePageMeta({
  middleware: (to) => navigateTo({
    path: to.path.replace(/maps-v2\/?$/, 'maps'),
    query: { ...to.query, source: 'v2' },
    hash: to.hash
  }, { replace: true })
});
</script>

<template>
  <div />
</template>

<script setup lang="ts">
import { useId } from 'vue'

/** A bordered group of settings with its title set into the top border. */
defineProps<{ title: string }>()

const titleId = useId()
</script>

<template>
  <div
    role="group"
    :aria-labelledby="titleId"
    class="flex min-w-0 flex-col gap-4 rounded-lg border border-zinc-300 p-4 dark:border-zinc-700 [&_label:not(.radio_label)]:text-base [&_legend]:text-base"
  >
    <h4
      :id="titleId"
      class="mx-auto -mt-7 bg-white px-4 text-center text-base text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
    >
      {{ title }}
    </h4>
    <slot />
  </div>
</template>

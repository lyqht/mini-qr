<script setup lang="ts">
import { type HTMLAttributes } from 'vue'
import { DialogOverlay, DialogPortal, DialogRoot } from 'radix-vue'
import { cn } from '@/lib/utils'

/**
 * A dialog that its parent opens with `open`, without a trigger inside it.
 * Its content is a DialogContent from radix-vue with a DialogTitle in it, which
 * becomes the dialog's accessible name.
 */
defineProps<{ open: boolean; class?: HTMLAttributes['class'] }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <DialogRoot :open="open" @update:open="(isOpen) => !isOpen && emit('close')">
    <DialogPortal>
      <DialogOverlay
        :class="
          cn(
            'fixed inset-0 z-50 flex items-center justify-center bg-black/50 text-center',
            $props.class
          )
        "
      >
        <slot />
      </DialogOverlay>
    </DialogPortal>
  </DialogRoot>
</template>

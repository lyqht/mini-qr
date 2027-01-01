<script setup lang="ts">
import { ref } from 'vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

/**
 * An info icon whose note shows on hover, as a tooltip would. A click (or a
 * tap, or Enter) still toggles it, for touch screens and keyboards.
 */
defineProps<{ id: string; label: string }>()

const open = ref(false)
// While the mouse is over the icon or the note, the note stays: a click on the
// icon then doesn't close what hovering opened.
let isHovered = false
// Leaving the icon for the note (or back) crosses a small gap: wait a moment
// before closing, so the pointer can make it across.
const CLOSE_DELAY_MS = 150
let closeTimer: ReturnType<typeof setTimeout> | undefined

function cancelClose() {
  clearTimeout(closeTimer)
}
function onPointerEnter(event: { pointerType: string }) {
  if (event.pointerType !== 'mouse') return
  isHovered = true
  cancelClose()
  open.value = true
}
function onPointerLeave(event: { pointerType: string }) {
  if (event.pointerType !== 'mouse') return
  isHovered = false
  cancelClose()
  closeTimer = setTimeout(() => (open.value = false), CLOSE_DELAY_MS)
}
function onOpenChange(value: boolean) {
  if (!value && isHovered) return
  cancelClose()
  open.value = value
}
</script>

<template>
  <Popover :open="open" @update:open="onOpenChange">
    <PopoverTrigger as-child>
      <button
        :id="id"
        type="button"
        class="icon-button relative -my-1 flex items-center"
        :aria-label="label"
        @pointerenter="onPointerEnter"
        @pointerleave="onPointerLeave"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
      </button>
    </PopoverTrigger>
    <PopoverContent
      class="w-64 p-3 text-sm"
      side="bottom"
      align="start"
      @open-auto-focus="(e: Event) => e.preventDefault()"
      @pointerenter="onPointerEnter"
      @pointerleave="onPointerLeave"
    >
      <slot />
    </PopoverContent>
  </Popover>
</template>

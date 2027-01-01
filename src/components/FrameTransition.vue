<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

/**
 * Opens the frame outwards from the QR code when `framed` turns on, and closes
 * it back onto the code when it turns off, so whatever sits around the preview
 * moves gradually instead of jumping.
 *
 * The slot marks its QR code with `data-preview-qr`. Only elements outside the
 * exported one are animated, so an export made midway is not affected.
 */
const props = defineProps<{ framed: boolean }>()

// Same timing as the frame settings (.expand in QRCodeCreate.vue).
const TIMING = { duration: 300, easing: 'ease' }

const boxEl = ref<HTMLElement | null>(null)
const contentEl = ref<HTMLElement | null>(null)

let animations: ReturnType<HTMLElement['animate']>[] = []
let closingFrame: HTMLElement | null = null

function stop() {
  animations.forEach((animation) => animation.cancel())
  animations = []
  closingFrame?.remove()
  closingFrame = null
}

/** The size of the box, and where the (square) QR code is inside it. */
function measure(box: HTMLElement) {
  const { left, top, width, height } = box.getBoundingClientRect()
  const qr = box.querySelector('[data-preview-qr]')?.getBoundingClientRect()
  return qr && { width, height, qr: { x: qr.left - left, y: qr.top - top, width: qr.width } }
}

type Layout = NonNullable<ReturnType<typeof measure>>

/** Moves content laid out as `from` so that its QR code covers the one in `to`. */
function alignQRCode(from: Layout, to: Layout) {
  const scale = to.qr.width / from.qr.width
  return `translate(${to.qr.x - from.qr.x * scale}px, ${to.qr.y - from.qr.y * scale}px) scale(${scale})`
}

/** Hides everything but the QR code, for content laid out as `layout`. */
function clipToQRCode({ width, height, qr }: Layout) {
  const right = width - qr.x - qr.width
  const bottom = height - qr.y - qr.width
  return `inset(${qr.y}px ${right}px ${bottom}px ${qr.x}px)`
}

function copyForClosing(content: HTMLElement, { width }: Layout) {
  const copy = content.cloneNode(true) as HTMLElement
  copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'))
  copy.setAttribute('aria-hidden', 'true')
  Object.assign(copy.style, { position: 'absolute', top: '0', left: '0', width: `${width}px` })
  return copy
}

watch(
  () => props.framed,
  async (framed) => {
    const box = boxEl.value
    const content = contentEl.value
    if (!box || !content) return

    // Before the slot updates: where things are now, which is midway when the
    // previous animation is still running, and where they would have settled.
    const start = measure(box)
    stop()
    const before = measure(box)
    if (!start || !before || !before.qr.width) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const copy = framed ? null : copyForClosing(content, before)

    await nextTick()
    const after = measure(box)
    if (props.framed !== framed || !after || !after.qr.width) return

    animations.push(
      box.animate(
        [start, after].map(({ width, height }) => ({
          width: `${width}px`,
          height: `${height}px`,
          overflow: 'hidden'
        })),
        TIMING
      )
    )
    if (copy) {
      box.append(copy)
      closingFrame = copy
      animations.push(
        copy.animate(
          {
            transform: [alignQRCode(before, start), alignQRCode(before, after)],
            clipPath: ['inset(0px 0px 0px 0px)', clipToQRCode(before)]
          },
          TIMING
        ),
        content.animate({ opacity: [0, 0] }, TIMING)
      )
    } else {
      // Keeps its final width, from the left in RTL too, while the box around it
      // is still narrower.
      const placed = { position: 'absolute', top: 0, left: 0, width: `${after.width}px` }
      animations.push(
        content.animate(
          [
            { ...placed, transform: alignQRCode(after, start), clipPath: clipToQRCode(after) },
            { ...placed, transform: 'none', clipPath: 'inset(0px 0px 0px 0px)' }
          ],
          TIMING
        )
      )
    }
    animations[0].onfinish = stop
  }
)

onBeforeUnmount(stop)
</script>

<template>
  <div ref="boxEl" class="relative">
    <div ref="contentEl" class="flow-root origin-top-left">
      <slot />
    </div>
  </div>
</template>

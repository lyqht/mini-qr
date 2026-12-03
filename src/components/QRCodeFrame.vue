<script setup lang="ts">
import {
  PREVIEW_FRAME_FONT_FAMILY,
  PREVIEW_FRAME_FONT_SIZE,
  PREVIEW_FRAME_GAP,
  PREVIEW_FRAME_LINE_HEIGHT,
  PREVIEW_QR_SIZE as PREVIEW_QRCODE_DIM_UNIT
} from '@/lib/qr-code'

interface FrameStyle {
  textColor?: string
  backgroundColor?: string
  borderColor?: string
  borderWidth?: string
  borderRadius?: string
  padding?: string
  fontSize?: string
  fontFamily?: string
  /** Frame background image (data:image URI or http(s) URL). Drawn over backgroundColor. */
  backgroundImage?: string
}

interface Props {
  frameText: string
  textPosition: 'top' | 'bottom' | 'left' | 'right'
  frameStyle?: FrameStyle
  /** Side captions only: caption column width in px. */
  captionWidth?: number
}

withDefaults(defineProps<Props>(), {
  textPosition: 'bottom',
  frameStyle: () => ({}),
  captionWidth: 200
})
</script>

<template>
  <div
    dir="ltr"
    :class="[
      'w-fit',
      textPosition === 'left' || textPosition === 'right' ? 'flex-row' : 'flex-col',
      {
        'flex-row-reverse': textPosition === 'left',
        'flex-col-reverse': textPosition === 'top'
      }
    ]"
    :style="{
      backgroundColor: frameStyle.backgroundColor,
      // Quoted, so a URL with parentheses in it still parses.
      backgroundImage: frameStyle.backgroundImage
        ? `url(${JSON.stringify(frameStyle.backgroundImage)})`
        : undefined,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      borderColor: frameStyle.borderColor,
      borderWidth: frameStyle.borderWidth,
      borderRadius: frameStyle.borderRadius,
      padding: frameStyle.padding,
      borderStyle: frameStyle.borderColor ? 'solid' : 'none',
      gap: `${PREVIEW_FRAME_GAP}px`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center'
    }"
  >
    <slot name="qr-code"></slot>
    <p
      dir="auto"
      :style="{
        color: frameStyle.textColor,
        fontFamily: frameStyle.fontFamily || PREVIEW_FRAME_FONT_FAMILY,
        fontSize: frameStyle.fontSize || `${PREVIEW_FRAME_FONT_SIZE}px`,
        lineHeight: PREVIEW_FRAME_LINE_HEIGHT,
        margin: 0,
        textAlign: 'center',
        [textPosition === 'left' || textPosition === 'right' ? 'width' : 'maxWidth']:
          textPosition === 'left' || textPosition === 'right'
            ? `${captionWidth}px`
            : `${PREVIEW_QRCODE_DIM_UNIT}px`,
        whiteSpace: 'pre-line'
      }"
    >
      {{ frameText }}
    </p>
  </div>
</template>

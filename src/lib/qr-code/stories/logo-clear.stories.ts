import type { Meta, StoryObj } from '@storybook/vue3'
import { h } from 'vue'
import QRPreview from './QRPreview.vue'
import type { QRCodeConfig } from '..'
import { readLogoShape } from '@/utils/logoShape'

// `hideBackgroundDots` decides how the dots behind the logo are cleared: by its
// bounding box (true, the default), by the convex hull of its shape ('wrap') or
// only where the logo is opaque ('shape'). Those two read the shape from
// `mask`: rows of '0'/'1' stretched over the image, '1' where it is
// opaque. The app derives the mask from the logo's pixels; these stories
// compute it from the same geometry the logo is drawn with.

// A capital "A" on a 100×100 canvas: three strokes with round caps.
const STROKE_WIDTH = 13
const STROKES = [
  [20, 90, 50, 10], // left leg
  [50, 10, 80, 90], // right leg
  [31, 62, 69, 62] // crossbar
]

const logo =
  'data:image/svg+xml,' +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'>" +
      `<path d='${STROKES.map(([x1, y1, x2, y2]) => `M${x1} ${y1}L${x2} ${y2}`).join('')}' ` +
      `fill='none' stroke='#111827' stroke-width='${STROKE_WIDTH}' stroke-linecap='round'/></svg>`
  )

// A point is on the letter when it is within half the stroke width of a stroke.
function isOnLetter(px: number, py: number): boolean {
  return STROKES.some(([x1, y1, x2, y2]) => {
    const along =
      ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2)
    const t = Math.min(1, Math.max(0, along))
    return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1))) <= STROKE_WIDTH / 2
  })
}

const MASK_SIZE = 48
const mask = Array.from({ length: MASK_SIZE }, (_, y) =>
  Array.from({ length: MASK_SIZE }, (_, x) =>
    isOnLetter(((x + 0.5) * 100) / MASK_SIZE, ((y + 0.5) * 100) / MASK_SIZE) ? '1' : '0'
  ).join('')
)

// Long enough for a dense code, so the cleared shape is easy to see.
const DATA =
  'https://github.com/lyqht/mini-qr — An app to create beautiful QR codes ' +
  'with custom dots, corners, frames, colours and logos, and to scan various ' +
  'QR code types.'

const config = (image: Partial<NonNullable<QRCodeConfig['image']>> = {}): QRCodeConfig => ({
  data: DATA,
  size: 300,
  errorCorrectionLevel: 'H',
  dots: { shape: 'extra-rounded', color: '#111827' },
  background: { color: '#ffffff' },
  image: { href: logo, sizeRatio: 0.4, mask, ...image }
})

const meta: Meta<typeof QRPreview> = {
  title: 'QR Lib / Clear logo space',
  component: QRPreview,
  argTypes: { data: { control: 'text' } },
  args: { data: DATA }
}
export default meta
type Story = StoryObj<typeof QRPreview>

// The default: the whole bounding box is cleared, leaving empty corners
// around the letter.
export const Rectangle: Story = { args: { config: config() } }

// The dots follow the letter's silhouette. Its counter and the gap between
// the legs lie inside the hull, so they are cleared as well.
export const Wrap: Story = { args: { config: config({ hideBackgroundDots: 'wrap' }) } }

// Only the strokes are cleared: the counter and the gap between the legs
// keep their dots.
export const Shape: Story = { args: { config: config({ hideBackgroundDots: 'shape' }) } }

// The margin shrinks the logo and keeps the dots that far from its strokes.
export const ShapeWithMargin: Story = {
  args: { config: config({ hideBackgroundDots: 'shape', margin: 4 }) }
}

// The same letter as a JPEG on a white background. A JPEG has no transparency
// to read a shape from, so the app treats its near-white pixels as transparent
// (readLogoShape) and draws that copy of the logo. The tinted QR background
// shows what was removed.
async function jpegOnWhite(): Promise<string> {
  const img = new Image()
  img.src = logo
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 400
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is not available')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg')
}

const loadJpeg = async () => {
  const jpeg = await jpegOnWhite()
  return { jpeg, shape: await readLogoShape(jpeg) }
}

const onTint = (image: Parameters<typeof config>[0]): QRCodeConfig => ({
  ...config(image),
  background: { color: '#fde68a' }
})

// Rectangle draws the JPEG as it is: a white box.
export const JpegOnWhiteRectangle: Story = {
  loaders: [loadJpeg],
  render:
    (args, { loaded }) =>
    () =>
      h(QRPreview, { ...args, config: onTint({ href: loaded.jpeg }) })
}

// Shape removes the white and clears only the dots under the letter.
export const JpegOnWhiteShape: Story = {
  loaders: [loadJpeg],
  render:
    (args, { loaded }) =>
    () =>
      h(QRPreview, {
        ...args,
        config: onTint({
          href: loaded.shape.keyedImage,
          mask: loaded.shape.mask,
          hideBackgroundDots: 'shape'
        })
      })
}

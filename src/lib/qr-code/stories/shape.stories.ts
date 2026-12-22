import type { Meta, StoryObj } from '@storybook/vue3'
import QRPreview from './QRPreview.vue'
import type { QRCodeConfig, QRShape } from '..'

// `shape` is the outline of the whole code. The code stays whole and goes in
// the largest square that fits inside the shape; decoy dots, as dense as the
// code, fill the rest. A custom shape is a mask: rows of '0'/'1', '1' inside.

const DATA = 'https://github.com/lyqht/mini-qr'

const config = (shape: QRShape): QRCodeConfig => ({
  data: DATA,
  size: 300,
  margin: 1,
  shape,
  dots: { shape: 'dots', color: '#be123c' },
  cornerSquares: { shape: 'extra-rounded', color: '#9f1239' },
  cornerDots: { shape: 'dot', color: '#9f1239' },
  background: { color: '#fff1f2' }
})

// A five-pointed star, as a mask: what the app reads from an uploaded image.
function starMask(size: number): string[] {
  const points = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? 0.2 : 0.5
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    return [0.5 + r * Math.cos(a), 0.53 + r * Math.sin(a)]
  })
  const inside = (x: number, y: number) => {
    let odd = false
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i]
      const [xj, yj] = points[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd
    }
    return odd
  }
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) =>
      inside((x + 0.5) / size, (y + 0.5) / size) ? '1' : '0'
    ).join('')
  )
}

const meta: Meta<typeof QRPreview> = {
  title: 'QR Lib / Shapes',
  component: QRPreview,
  argTypes: { data: { control: 'text' } },
  args: { data: DATA }
}
export default meta
type Story = StoryObj<typeof QRPreview>

export const Circle: Story = { args: { config: config('circle') } }

export const Heart: Story = { args: { config: config('heart') } }

// The code sits on the triangle's base, where it is widest.
export const Triangle: Story = { args: { config: config('triangle') } }

export const CustomMask: Story = { args: { config: config({ mask: starMask(128) }) } }

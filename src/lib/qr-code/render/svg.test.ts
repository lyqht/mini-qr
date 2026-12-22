import { describe, expect, it } from 'vitest'
import { renderQrFragment, wrapAsSvg } from './svg'
import { buildMatrix } from '../matrix'
import { layoutShape } from './shapes'
import { DEFAULT_CONFIG, type QRShape, type ResolvedQRCodeConfig } from '../types'

function baseConfig(overrides: Partial<ResolvedQRCodeConfig> = {}): ResolvedQRCodeConfig {
  return {
    data: 'https://example.com',
    size: 200,
    margin: 0,
    errorCorrectionLevel: 'Q',
    dots: { ...DEFAULT_CONFIG.dots },
    cornerSquares: { ...DEFAULT_CONFIG.cornerSquares },
    cornerDots: { ...DEFAULT_CONFIG.cornerDots },
    background: { ...DEFAULT_CONFIG.background },
    ...overrides
  }
}

describe('renderQrFragment + wrapAsSvg', () => {
  it('produces an SVG document with a viewBox', () => {
    const { fragment } = renderQrFragment(baseConfig())
    const svg = wrapAsSvg(fragment, 200, 200)
    expect(svg).toMatch(/^<svg /)
    expect(svg).toContain('viewBox="0 0 200 200"')
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
  })

  it('emits vector path elements for the dots', () => {
    const { fragment } = renderQrFragment(baseConfig())
    const pathMatches = fragment.match(/<path /g) ?? []
    expect(pathMatches.length).toBeGreaterThanOrEqual(2) // dots + corner-squares at minimum
  })

  it('never embeds a raster image for the matrix itself', () => {
    const { fragment } = renderQrFragment(baseConfig())
    // No `<image>` for the matrix — only the optional centre logo may use it.
    expect(fragment).not.toContain('<image')
  })

  it('embeds a centre logo as <image> when image is provided', () => {
    const { fragment } = renderQrFragment(
      baseConfig({
        image: { href: 'https://example.com/logo.png', sizeRatio: 0.3 }
      })
    )
    expect(fragment).toContain('<image')
    expect(fragment).toContain('href="https://example.com/logo.png"')
  })

  it('respects background.color when set to a concrete value', () => {
    const { fragment } = renderQrFragment(baseConfig({ background: { color: '#fffaee' } }))
    expect(fragment).toContain('class="qr-bg"')
    expect(fragment).toContain('fill="#fffaee"')
  })

  it('omits the background rect for transparent backgrounds', () => {
    const { fragment } = renderQrFragment(baseConfig({ background: { color: 'transparent' } }))
    expect(fragment).not.toContain('class="qr-bg"')
  })

  it('survives an XSS-y image href without breaking attribute quoting', () => {
    const { fragment } = renderQrFragment(
      baseConfig({ image: { href: 'a"><script>alert(1)</script>' } })
    )
    expect(fragment).not.toContain('<script>')
    expect(fragment).toContain('&quot;')
  })

  it('boosts a low error-correction level to Q for matrix generation when an image is set (#309)', () => {
    const data = 'https://a.co'
    const { count: countAtL } = buildMatrix(data, 'L')
    const { count: countAtQ } = buildMatrix(data, 'Q')

    const { matrixCount } = renderQrFragment(
      baseConfig({
        data,
        errorCorrectionLevel: 'L',
        image: { href: 'logo.png', sizeRatio: 0.4 }
      })
    )

    expect(matrixCount).not.toBe(countAtL)
    expect(matrixCount).toBe(countAtQ)
  })

  it('leaves the error-correction level alone when no image is set', () => {
    const data = 'https://a.co'
    const { count: countAtL } = buildMatrix(data, 'L')

    const { matrixCount } = renderQrFragment(baseConfig({ data, errorCorrectionLevel: 'L' }))

    expect(matrixCount).toBe(countAtL)
  })

  it('honours an explicit margin=0 verbatim — no quiet zone is forced onto the renderer (#308)', () => {
    // The ISO/IEC 18004 quiet-zone minimum is applied as a *default*
    // (DEFAULT_CONFIG.margin, see core.ts/svg-export.ts's resolveConfig) for
    // configs that omit margin entirely — never as a floor here. Forcing it
    // unconditionally at this layer would shrink module pixel density for
    // every caller, including small/high-density exports where that breaks
    // real-world scanning (confirmed while investigating #308: a stylised
    // 200px export with moderate-length data stopped decoding once its
    // modules were forced to shrink for an unwanted quiet zone).
    const zero = renderQrFragment(baseConfig({ margin: 0 }))
    const four = renderQrFragment(baseConfig({ margin: 4 }))
    expect(zero.fragment).not.toBe(four.fragment)
  })
})

describe('renderQrFragment with a shape', () => {
  /** The cells a `square`-dot path draws, given where its grid starts. */
  function cellsOf(fragment: string, cls: string, x0: number, y0: number, size: number) {
    const d = new RegExp(`class="${cls}"[^>]* d="([^"]*)"`).exec(fragment)?.[1] ?? ''
    return [...d.matchAll(/M([-\d.e]+) ([-\d.e]+)h/g)]
      .map(
        ([, x, y]) =>
          `${Math.round((Number(y) - y0) / size)},${Math.round((Number(x) - x0) / size)}`
      )
      .sort()
  }

  it('renders a square exactly as no shape at all', () => {
    expect(renderQrFragment(baseConfig({ shape: 'square', margin: 2 })).fragment).toBe(
      renderQrFragment(baseConfig({ margin: 2 })).fragment
    )
  })

  it('draws decoys only with a shape', () => {
    expect(renderQrFragment(baseConfig()).fragment).not.toContain('qr-shape-fill')
    const shapes: QRShape[] = ['circle', 'heart', 'triangle', { mask: ['111', '111', '111'] }]
    for (const shape of shapes) {
      expect(renderQrFragment(baseConfig({ shape })).fragment).toContain('class="qr-shape-fill"')
    }
  })

  for (const shape of ['circle', 'heart', 'triangle'] as const) {
    it(`draws the same code inside the ${shape}, only smaller`, () => {
      const plain = baseConfig({ margin: 1 })
      const shaped = baseConfig({ margin: 1, shape })
      const { count } = buildMatrix(plain.data, plain.errorCorrectionLevel)
      const layout = layoutShape(shape, count)!
      const plainSize = 200 / (count + 2)
      // The shape's grid, its half-module edge and the margin on each side.
      const shapedSize = 200 / (layout.gridSize + 3)
      const shapedCells = cellsOf(
        renderQrFragment(shaped).fragment,
        'qr-dots',
        (1.5 + layout.codeCol) * shapedSize,
        (1.5 + layout.codeRow) * shapedSize,
        shapedSize
      )
      expect(shapedCells.length).toBeGreaterThan(0)
      expect(shapedCells).toEqual(
        cellsOf(renderQrFragment(plain).fragment, 'qr-dots', plainSize, plainSize, plainSize)
      )
    })
  }

  it('fills only the shape, its edge and its margin with the background', () => {
    const config = baseConfig({ shape: 'heart', margin: 2, background: { color: '#ff0000' } })
    const { fragment } = renderQrFragment(config)
    expect(fragment).not.toContain('<rect class="qr-bg"')
    const bg = /<path class="qr-bg"[^>]*>/.exec(fragment)?.[0] ?? ''
    expect(bg).toContain('fill="#ff0000"')
    // The half-module edge and the margin are a stroke reaching that far out
    // from the outline: to the image's edge, as the shape spans the grid.
    const { count } = buildMatrix(config.data, config.errorCorrectionLevel)
    const moduleSize = 200 / (layoutShape('heart', count)!.gridSize + 5)
    expect(Number(/stroke-width="([\d.]+)"/.exec(bg)?.[1])).toBeCloseTo(5 * moduleSize)
  })

  it("keeps a shape's background under the dots along its edge, with no margin", () => {
    const config = baseConfig({ shape: 'circle', background: { color: '#ff0000' } })
    const { count } = buildMatrix(config.data, config.errorCorrectionLevel)
    const moduleSize = 200 / (layoutShape('circle', count)!.gridSize + 1)
    const bg = /<path class="qr-bg"[^>]*>/.exec(renderQrFragment(config).fragment)?.[0] ?? ''
    expect(Number(/stroke-width="([\d.]+)"/.exec(bg)?.[1])).toBeCloseTo(moduleSize)
  })

  it('draws a shape it falls back on as a square', () => {
    expect(renderQrFragment(baseConfig({ shape: { mask: ['0'] } })).fragment).toBe(
      renderQrFragment(baseConfig()).fragment
    )
  })
})

/**
 * Glyph Atlas - renders glyphs to a texture atlas for GPU rendering
 */

export interface GlyphInfo {
  // Position in atlas (pixels)
  x: number;
  y: number;
  width: number;
  height: number;
  // Offset from cell origin to glyph origin
  offsetX: number;
  offsetY: number;
  // Atlas page (for future multi-page support)
  page: number;
}

export interface AtlasConfig {
  fontSize: number;
  fontFamily: string;
  cellWidth: number;
  cellHeight: number;
}

export class GlyphAtlas {
  private canvas: OffscreenCanvas;
  private ctx: OffscreenCanvasRenderingContext2D;
  private cache: Map<string, GlyphInfo> = new Map();

  // Current position in atlas
  private currentX = 0;
  private currentY = 0;
  private rowHeight = 0;

  readonly width: number;
  readonly height: number;
  readonly cellWidth: number;
  readonly cellHeight: number;

  private dirty = false;

  constructor(
    width: number = 2048,
    height: number = 2048,
    public config: AtlasConfig
  ) {
    this.width = width;
    this.height = height;
    this.cellWidth = config.cellWidth;
    this.cellHeight = config.cellHeight;

    this.canvas = new OffscreenCanvas(width, height);
    const ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Failed to create 2D context");
    this.ctx = ctx;

    // Configure text rendering
    this.ctx.font = `${config.fontSize}px ${config.fontFamily}`;
    this.ctx.textBaseline = "top";
    this.ctx.fillStyle = "white";

    // Clear to transparent black
    this.ctx.clearRect(0, 0, width, height);
  }

  /**
   * Generate a cache key for a glyph
   */
  private getCacheKey(
    codepoint: number,
    flags: number
  ): string {
    // Include style flags in key (bold, italic affect rendering)
    return `${codepoint}:${flags & 0x03}`; // Just bold (0x01) and italic (0x02)
  }

  /**
   * Get or create a glyph in the atlas
   */
  getGlyph(codepoint: number, flags: number = 0): GlyphInfo {
    const key = this.getCacheKey(codepoint, flags);
    let info = this.cache.get(key);

    if (!info) {
      info = this.renderGlyph(codepoint, flags);
      this.cache.set(key, info);
      this.dirty = true;
    }

    return info;
  }

  /**
   * Render a glyph to the atlas
   */
  private renderGlyph(codepoint: number, flags: number): GlyphInfo {
    const char = codepoint > 0 ? String.fromCodePoint(codepoint) : " ";

    // Build font style
    const bold = (flags & 0x01) !== 0;
    const italic = (flags & 0x02) !== 0;
    let fontStyle = "";
    if (italic) fontStyle += "italic ";
    if (bold) fontStyle += "bold ";
    this.ctx.font = `${fontStyle}${this.config.fontSize}px ${this.config.fontFamily}`;

    // Measure the glyph
    const metrics = this.ctx.measureText(char);
    const glyphWidth = Math.ceil(metrics.width) || this.cellWidth;
    const glyphHeight = this.cellHeight;

    // Check if we need to move to next row
    if (this.currentX + glyphWidth > this.width) {
      this.currentX = 0;
      this.currentY += this.rowHeight;
      this.rowHeight = 0;
    }

    // Check if atlas is full
    if (this.currentY + glyphHeight > this.height) {
      console.warn("Glyph atlas is full!");
      // Return a placeholder
      return {
        x: 0,
        y: 0,
        width: this.cellWidth,
        height: this.cellHeight,
        offsetX: 0,
        offsetY: 0,
        page: 0,
      };
    }

    // Draw the glyph
    const x = this.currentX;
    const y = this.currentY;

    this.ctx.fillStyle = "white";
    this.ctx.fillText(char, x, y);

    // Update position
    this.currentX += glyphWidth + 1; // 1px padding
    this.rowHeight = Math.max(this.rowHeight, glyphHeight + 1);

    return {
      x,
      y,
      width: glyphWidth,
      height: glyphHeight,
      offsetX: 0,
      offsetY: 0,
      page: 0,
    };
  }

  /**
   * Check if atlas has been modified since last getImageData
   */
  isDirty(): boolean {
    return this.dirty;
  }

  /**
   * Get the atlas image data
   */
  getImageData(): ImageData {
    this.dirty = false;
    return this.ctx.getImageData(0, 0, this.width, this.height);
  }

  /**
   * Get the canvas for direct use
   */
  getCanvas(): OffscreenCanvas {
    return this.canvas;
  }

  /**
   * Clear the atlas
   */
  clear() {
    this.cache.clear();
    this.currentX = 0;
    this.currentY = 0;
    this.rowHeight = 0;
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.dirty = true;
  }
}

/**
 * Calculate cell dimensions from font size
 */
export function calculateCellSize(
  fontSize: number,
  fontFamily: string
): { cellWidth: number; cellHeight: number } {
  const canvas = new OffscreenCanvas(100, 100);
  const ctx = canvas.getContext("2d")!;
  ctx.font = `${fontSize}px ${fontFamily}`;

  // Measure a representative character (M is often used for monospace)
  const metrics = ctx.measureText("M");
  const cellWidth = Math.ceil(metrics.width);
  const cellHeight = Math.ceil(fontSize * 1.2); // Line height ~1.2x font size

  return { cellWidth, cellHeight };
}

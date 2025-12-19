/**
 * WebGPU Terminal Renderer
 *
 * Renders terminal cells using WebGPU with instanced rendering.
 */

import type { Cell } from "../ghostty.ts";
import { GlyphAtlas, calculateCellSize, type AtlasConfig } from "./atlas.ts";

// Vertex shader
const vertexShader = /* wgsl */ `
struct Uniforms {
  resolution: vec2f,
  cellSize: vec2f,
  atlasSize: vec2f,
}

struct VertexInput {
  @location(0) position: vec2f,    // Quad vertex (0,0), (1,0), (0,1), (1,1)
  @location(1) cellPos: vec2f,     // Cell grid position
  @location(2) atlasPos: vec4f,    // Atlas x,y,w,h
  @location(3) fgColor: vec4f,     // Foreground RGBA
  @location(4) bgColor: vec4f,     // Background RGBA
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) texCoord: vec2f,
  @location(1) fgColor: vec4f,
  @location(2) bgColor: vec4f,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;

@vertex
fn main(input: VertexInput) -> VertexOutput {
  var output: VertexOutput;
  
  // Calculate pixel position
  let pixelPos = (input.cellPos + input.position) * uniforms.cellSize;
  
  // Convert to clip space (-1 to 1)
  let clipPos = (pixelPos / uniforms.resolution) * 2.0 - 1.0;
  output.position = vec4f(clipPos.x, -clipPos.y, 0.0, 1.0);
  
  // Calculate texture coordinates
  let atlasUV = input.atlasPos.xy + input.position * input.atlasPos.zw;
  output.texCoord = atlasUV / uniforms.atlasSize;
  
  output.fgColor = input.fgColor;
  output.bgColor = input.bgColor;
  
  return output;
}
`;

// Fragment shader
const fragmentShader = /* wgsl */ `
@group(0) @binding(1) var atlasSampler: sampler;
@group(0) @binding(2) var atlasTexture: texture_2d<f32>;

struct FragmentInput {
  @location(0) texCoord: vec2f,
  @location(1) fgColor: vec4f,
  @location(2) bgColor: vec4f,
}

@fragment
fn main(input: FragmentInput) -> @location(0) vec4f {
  // Sample the glyph from atlas (white text on transparent background)
  let glyphAlpha = textureSample(atlasTexture, atlasSampler, input.texCoord).a;
  
  // Blend foreground and background based on glyph alpha
  return mix(input.bgColor, input.fgColor, glyphAlpha);
}
`;

export interface RendererConfig {
  fontSize?: number;
  fontFamily?: string;
  bgColor?: number; // 0xRRGGBB
  fgColor?: number; // 0xRRGGBB
}

const DEFAULT_CONFIG: Required<RendererConfig> = {
  fontSize: 16,
  fontFamily: "monospace",
  bgColor: 0x1a1b26,
  fgColor: 0xc0caf5,
};

export class WebGPURenderer {
  private device!: GPUDevice;
  private context!: GPUCanvasContext;
  private pipeline!: GPURenderPipeline;
  private uniformBuffer!: GPUBuffer;
  private vertexBuffer!: GPUBuffer;
  private instanceBuffer!: GPUBuffer;
  private bindGroup!: GPUBindGroup;
  private atlasTexture!: GPUTexture;
  private atlasSampler!: GPUSampler;

  private atlas: GlyphAtlas;
  private config: Required<RendererConfig>;
  private cellWidth: number;
  private cellHeight: number;

  private maxCells: number;
  private instanceData: Float32Array;

  // Cursor state
  private cursorX: number = 0;
  private cursorY: number = 0;
  private cursorVisible: boolean = true;
  private cursorBlinkOn: boolean = true;
  private cursorBlinkInterval: ReturnType<typeof setInterval> | null = null;

  readonly canvas: HTMLCanvasElement;

  private constructor(
    canvas: HTMLCanvasElement,
    device: GPUDevice,
    config: Required<RendererConfig>,
    atlas: GlyphAtlas,
    cellWidth: number,
    cellHeight: number
  ) {
    this.canvas = canvas;
    this.device = device;
    this.config = config;
    this.atlas = atlas;
    this.cellWidth = cellWidth;
    this.cellHeight = cellHeight;

    // Calculate max cells based on canvas size
    const cols = Math.ceil(canvas.width / cellWidth);
    const rows = Math.ceil(canvas.height / cellHeight);
    this.maxCells = cols * rows;

    // Instance data: 16 floats per cell
    // cellPos(2) + atlasPos(4) + fgColor(4) + bgColor(4) = 14 floats, padded to 16
    this.instanceData = new Float32Array(this.maxCells * 16);
  }

  static async create(
    canvas: HTMLCanvasElement,
    config: RendererConfig = {}
  ): Promise<WebGPURenderer> {
    const fullConfig = { ...DEFAULT_CONFIG, ...config };

    // Check WebGPU support
    if (!navigator.gpu) {
      throw new Error("WebGPU not supported");
    }

    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      throw new Error("Failed to get WebGPU adapter");
    }

    const device = await adapter.requestDevice();

    // Calculate cell size
    const { cellWidth, cellHeight } = calculateCellSize(
      fullConfig.fontSize,
      fullConfig.fontFamily
    );

    // Create glyph atlas
    const atlasConfig: AtlasConfig = {
      fontSize: fullConfig.fontSize,
      fontFamily: fullConfig.fontFamily,
      cellWidth,
      cellHeight,
    };
    const atlas = new GlyphAtlas(2048, 2048, atlasConfig);

    const renderer = new WebGPURenderer(
      canvas,
      device,
      fullConfig,
      atlas,
      cellWidth,
      cellHeight
    );

    await renderer.initialize();
    return renderer;
  }

  private async initialize() {
    // Configure canvas context
    this.context = this.canvas.getContext("webgpu")!;
    const format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({
      device: this.device,
      format,
      alphaMode: "premultiplied",
    });

    // Create shader modules
    const vertexModule = this.device.createShaderModule({
      code: vertexShader,
    });
    const fragmentModule = this.device.createShaderModule({
      code: fragmentShader,
    });

    // Create uniform buffer
    this.uniformBuffer = this.device.createBuffer({
      size: 32, // 6 floats + padding
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // Create vertex buffer (unit quad)
    const quadVertices = new Float32Array([
      0, 0, 1, 0, 0, 1, 1, 1,
    ]);
    this.vertexBuffer = this.device.createBuffer({
      size: quadVertices.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.vertexBuffer, 0, quadVertices);

    // Create instance buffer
    this.instanceBuffer = this.device.createBuffer({
      size: this.instanceData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });

    // Create atlas texture
    this.atlasTexture = this.device.createTexture({
      size: [this.atlas.width, this.atlas.height],
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });

    // Create sampler
    this.atlasSampler = this.device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
    });

    // Create bind group layout
    const bindGroupLayout = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: "uniform" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.FRAGMENT,
          sampler: { type: "filtering" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float" },
        },
      ],
    });

    // Create bind group
    this.bindGroup = this.device.createBindGroup({
      layout: bindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: this.atlasSampler },
        { binding: 2, resource: this.atlasTexture.createView() },
      ],
    });

    // Create pipeline layout
    const pipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [bindGroupLayout],
    });

    // Create render pipeline
    this.pipeline = this.device.createRenderPipeline({
      layout: pipelineLayout,
      vertex: {
        module: vertexModule,
        entryPoint: "main",
        buffers: [
          // Vertex buffer (quad corners)
          {
            arrayStride: 8,
            stepMode: "vertex",
            attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }],
          },
          // Instance buffer
          {
            arrayStride: 64, // 16 floats * 4 bytes
            stepMode: "instance",
            attributes: [
              { shaderLocation: 1, offset: 0, format: "float32x2" }, // cellPos
              { shaderLocation: 2, offset: 8, format: "float32x4" }, // atlasPos
              { shaderLocation: 3, offset: 24, format: "float32x4" }, // fgColor
              { shaderLocation: 4, offset: 40, format: "float32x4" }, // bgColor
            ],
          },
        ],
      },
      fragment: {
        module: fragmentModule,
        entryPoint: "main",
        targets: [{ format: navigator.gpu.getPreferredCanvasFormat() }],
      },
      primitive: {
        topology: "triangle-strip",
      },
    });

    // Update uniforms
    this.updateUniforms();
  }

  private updateUniforms() {
    const uniforms = new Float32Array([
      this.canvas.width,
      this.canvas.height,
      this.cellWidth,
      this.cellHeight,
      this.atlas.width,
      this.atlas.height,
      0,
      0, // padding
    ]);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, uniforms);
  }

  private updateAtlasTexture() {
    if (!this.atlas.isDirty()) return;

    const imageData = this.atlas.getImageData();
    this.device.queue.writeTexture(
      { texture: this.atlasTexture },
      imageData.data,
      { bytesPerRow: this.atlas.width * 4, rowsPerImage: this.atlas.height },
      { width: this.atlas.width, height: this.atlas.height }
    );
  }

  /**
   * Render terminal cells
   */
  render(cells: Cell[], cols: number, _rows: number) {
    const cellCount = Math.min(cells.length, this.maxCells);
    const showCursor = this.cursorVisible && this.cursorBlinkOn;

    // Build instance data
    for (let i = 0; i < cellCount; i++) {
      const cell = cells[i]!;
      const x = i % cols;
      const y = Math.floor(i / cols);

      // Check if this is the cursor position
      const isCursorCell = showCursor && x === this.cursorX && y === this.cursorY;

      // Get glyph from atlas
      const glyph = this.atlas.getGlyph(cell.codepoint, cell.flags);

      // Instance offset (16 floats per instance)
      const offset = i * 16;

      // Cell position
      this.instanceData[offset + 0] = x;
      this.instanceData[offset + 1] = y;

      // Atlas position (x, y, w, h)
      this.instanceData[offset + 2] = glyph.x;
      this.instanceData[offset + 3] = glyph.y;
      this.instanceData[offset + 4] = glyph.width;
      this.instanceData[offset + 5] = glyph.height;

      // For cursor cell, show a block cursor by using contrasting colors
      if (isCursorCell) {
        // Use the default foreground color for cursor background (visible block)
        const cursorBgR = ((this.config.fgColor >> 16) & 0xff) / 255;
        const cursorBgG = ((this.config.fgColor >> 8) & 0xff) / 255;
        const cursorBgB = (this.config.fgColor & 0xff) / 255;

        // Use the default background color for cursor text
        const cursorFgR = ((this.config.bgColor >> 16) & 0xff) / 255;
        const cursorFgG = ((this.config.bgColor >> 8) & 0xff) / 255;
        const cursorFgB = (this.config.bgColor & 0xff) / 255;

        // Foreground (text on cursor)
        this.instanceData[offset + 6] = cursorFgR;
        this.instanceData[offset + 7] = cursorFgG;
        this.instanceData[offset + 8] = cursorFgB;
        this.instanceData[offset + 9] = 1.0;

        // Background (cursor block color)
        this.instanceData[offset + 10] = cursorBgR;
        this.instanceData[offset + 11] = cursorBgG;
        this.instanceData[offset + 12] = cursorBgB;
        this.instanceData[offset + 13] = 1.0;
      } else {
        // Foreground color (RGBA normalized)
        this.instanceData[offset + 6] = cell.fgR / 255;
        this.instanceData[offset + 7] = cell.fgG / 255;
        this.instanceData[offset + 8] = cell.fgB / 255;
        this.instanceData[offset + 9] = 1.0;

        // Background color (RGBA normalized)
        this.instanceData[offset + 10] = cell.bgR / 255;
        this.instanceData[offset + 11] = cell.bgG / 255;
        this.instanceData[offset + 12] = cell.bgB / 255;
        this.instanceData[offset + 13] = 1.0;
      }

      // Padding
      this.instanceData[offset + 14] = 0;
      this.instanceData[offset + 15] = 0;
    }

    // Update buffers
    this.device.queue.writeBuffer(
      this.instanceBuffer,
      0,
      this.instanceData.buffer,
      0,
      cellCount * 16 * 4 // bytes, not floats
    );
    this.updateAtlasTexture();

    // Create command encoder
    const encoder = this.device.createCommandEncoder();

    // Begin render pass
    const textureView = this.context.getCurrentTexture().createView();
    const renderPass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: textureView,
          clearValue: {
            r: ((this.config.bgColor >> 16) & 0xff) / 255,
            g: ((this.config.bgColor >> 8) & 0xff) / 255,
            b: (this.config.bgColor & 0xff) / 255,
            a: 1.0,
          },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });

    renderPass.setPipeline(this.pipeline);
    renderPass.setBindGroup(0, this.bindGroup);
    renderPass.setVertexBuffer(0, this.vertexBuffer);
    renderPass.setVertexBuffer(1, this.instanceBuffer);
    renderPass.draw(4, cellCount);
    renderPass.end();

    // Submit
    this.device.queue.submit([encoder.finish()]);
  }

  /**
   * Resize the renderer
   */
  resize(width: number, height: number) {
    this.canvas.width = width;
    this.canvas.height = height;

    // Recalculate max cells
    const cols = Math.ceil(width / this.cellWidth);
    const rows = Math.ceil(height / this.cellHeight);
    const newMaxCells = cols * rows;

    if (newMaxCells > this.maxCells) {
      this.maxCells = newMaxCells;
      this.instanceData = new Float32Array(this.maxCells * 16);

      // Recreate instance buffer
      this.instanceBuffer.destroy();
      this.instanceBuffer = this.device.createBuffer({
        size: this.instanceData.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }

    this.updateUniforms();
  }

  /**
   * Get cell dimensions
   */
  getCellSize(): { width: number; height: number } {
    return { width: this.cellWidth, height: this.cellHeight };
  }

  /**
   * Set cursor position
   */
  setCursor(x: number, y: number, visible: boolean = true) {
    this.cursorX = x;
    this.cursorY = y;
    this.cursorVisible = visible;
  }

  /**
   * Start cursor blinking
   */
  startCursorBlink(intervalMs: number = 530) {
    this.stopCursorBlink();
    this.cursorBlinkOn = true;
    this.cursorBlinkInterval = setInterval(() => {
      this.cursorBlinkOn = !this.cursorBlinkOn;
    }, intervalMs);
  }

  /**
   * Stop cursor blinking (cursor stays visible)
   */
  stopCursorBlink() {
    if (this.cursorBlinkInterval) {
      clearInterval(this.cursorBlinkInterval);
      this.cursorBlinkInterval = null;
    }
    this.cursorBlinkOn = true;
  }

  /**
   * Check if cursor should be drawn
   */
  isCursorVisible(): boolean {
    return this.cursorVisible && this.cursorBlinkOn;
  }

  /**
   * Get cursor position
   */
  getCursor(): { x: number; y: number } {
    return { x: this.cursorX, y: this.cursorY };
  }

  /**
   * Dispose renderer resources
   */
  dispose() {
    this.stopCursorBlink();
    this.uniformBuffer.destroy();
    this.vertexBuffer.destroy();
    this.instanceBuffer.destroy();
    this.atlasTexture.destroy();
  }
}

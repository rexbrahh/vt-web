/**
 * TypeScript bindings for libghostty-vt WASM module
 */

// Cell flags
export const CellFlags = {
  BOLD: 1 << 0,
  ITALIC: 1 << 1,
  UNDERLINE: 1 << 2,
  STRIKETHROUGH: 1 << 3,
  INVERSE: 1 << 4,
  INVISIBLE: 1 << 5,
  BLINK: 1 << 6,
  FAINT: 1 << 7,
} as const;

// Dirty state
export const enum DirtyState {
  None = 0,
  Partial = 1,
  Full = 2,
}

// Cell structure (16 bytes)
export interface Cell {
  codepoint: number;
  fgR: number;
  fgG: number;
  fgB: number;
  bgR: number;
  bgG: number;
  bgB: number;
  flags: number;
  width: number;
  hyperlinkId: number;
  graphemeLen: number;
}

// WASM exports interface
interface GhosttyExports {
  memory: WebAssembly.Memory;

  // Memory allocation
  ghostty_wasm_alloc_u8_array(len: number): number;
  ghostty_wasm_free_u8_array(ptr: number, len: number): void;

  // Terminal lifecycle
  ghostty_terminal_new(cols: number, rows: number): number;
  ghostty_terminal_free(term: number): void;
  ghostty_terminal_resize(term: number, cols: number, rows: number): void;
  ghostty_terminal_write(term: number, data: number, len: number): void;

  // RenderState API
  ghostty_render_state_update(term: number): number;
  ghostty_render_state_get_cols(term: number): number;
  ghostty_render_state_get_rows(term: number): number;
  ghostty_render_state_get_cursor_x(term: number): number;
  ghostty_render_state_get_cursor_y(term: number): number;
  ghostty_render_state_get_cursor_visible(term: number): boolean;
  ghostty_render_state_get_bg_color(term: number): number;
  ghostty_render_state_get_fg_color(term: number): number;
  ghostty_render_state_is_row_dirty(term: number, y: number): boolean;
  ghostty_render_state_mark_clean(term: number): void;
  ghostty_render_state_get_viewport(
    term: number,
    outBuffer: number,
    bufferSize: number
  ): number;
  ghostty_render_state_get_grapheme(
    term: number,
    row: number,
    col: number,
    outBuffer: number,
    bufferSize: number
  ): number;

  // Terminal modes
  ghostty_terminal_is_alternate_screen(term: number): boolean;
  ghostty_terminal_has_mouse_tracking(term: number): boolean;
  ghostty_terminal_get_mode(
    term: number,
    mode: number,
    isAnsi: boolean
  ): boolean;

  // Scrollback
  ghostty_terminal_get_scrollback_length(term: number): number;
  ghostty_terminal_get_scrollback_line(
    term: number,
    offset: number,
    outBuffer: number,
    bufferSize: number
  ): number;

  // Response API
  ghostty_terminal_has_response(term: number): boolean;
  ghostty_terminal_read_response(
    term: number,
    outBuffer: number,
    bufferSize: number
  ): number;
}

// Size of GhosttyCell struct (16 bytes)
const CELL_SIZE = 16;

let wasmExports: GhosttyExports | null = null;

/**
 * Initialize the Ghostty WASM module
 */
export async function init(wasmUrl: string = "/wasm/ghostty-vt.wasm") {
  if (wasmExports) return;

  const response = await fetch(wasmUrl);
  const wasmBytes = await response.arrayBuffer();

  // Compile the module first
  const wasmModule = await WebAssembly.compile(wasmBytes);

  // We need a reference to the instance for the log function
  let instance: WebAssembly.Instance;

  // The WASM module requires an env module with a log function
  const importObject = {
    env: {
      // Log function for debug output from WASM
      log: (ptr: number, len: number) => {
        const exports = instance.exports as unknown as GhosttyExports;
        const bytes = new Uint8Array(exports.memory.buffer, ptr, len);
        console.log("[ghostty-vt]", new TextDecoder().decode(bytes));
      },
    },
  };

  instance = await WebAssembly.instantiate(wasmModule, importObject);
  wasmExports = instance.exports as unknown as GhosttyExports;
}

/**
 * Get the WASM exports (must call init() first)
 */
export function getExports(): GhosttyExports {
  if (!wasmExports) {
    throw new Error("Ghostty WASM not initialized. Call init() first.");
  }
  return wasmExports;
}

/**
 * Terminal class - wraps the WASM terminal
 */
export class Terminal {
  private ptr: number;
  private _cols: number;
  private _rows: number;
  private cellBuffer: Uint8Array;
  private cellBufferPtr: number;
  private writeBuffer: Uint8Array;
  private writeBufferPtr: number;
  private encoder = new TextEncoder();

  constructor(cols: number = 80, rows: number = 24) {
    const exports = getExports();

    this.ptr = exports.ghostty_terminal_new(cols, rows);
    if (this.ptr === 0) {
      throw new Error("Failed to create terminal");
    }

    this._cols = cols;
    this._rows = rows;

    // Allocate cell buffer (16 bytes per cell)
    const cellCount = cols * rows;
    const cellBufferSize = cellCount * CELL_SIZE;
    this.cellBufferPtr = exports.ghostty_wasm_alloc_u8_array(cellBufferSize);
    this.cellBuffer = new Uint8Array(
      exports.memory.buffer,
      this.cellBufferPtr,
      cellBufferSize
    );

    // Allocate write buffer (4KB should be enough for most writes)
    const writeBufferSize = 4096;
    this.writeBufferPtr = exports.ghostty_wasm_alloc_u8_array(writeBufferSize);
    this.writeBuffer = new Uint8Array(
      exports.memory.buffer,
      this.writeBufferPtr,
      writeBufferSize
    );
  }

  get cols(): number {
    return this._cols;
  }

  get rows(): number {
    return this._rows;
  }

  /**
   * Free the terminal resources
   */
  dispose() {
    const exports = getExports();
    exports.ghostty_wasm_free_u8_array(
      this.cellBufferPtr,
      this._cols * this._rows * CELL_SIZE
    );
    exports.ghostty_wasm_free_u8_array(this.writeBufferPtr, 4096);
    exports.ghostty_terminal_free(this.ptr);
    this.ptr = 0;
  }

  /**
   * Resize the terminal
   */
  resize(cols: number, rows: number) {
    const exports = getExports();

    // Free old cell buffer
    exports.ghostty_wasm_free_u8_array(
      this.cellBufferPtr,
      this._cols * this._rows * CELL_SIZE
    );

    // Resize terminal
    exports.ghostty_terminal_resize(this.ptr, cols, rows);
    this._cols = cols;
    this._rows = rows;

    // Allocate new cell buffer
    const cellCount = cols * rows;
    const cellBufferSize = cellCount * CELL_SIZE;
    this.cellBufferPtr = exports.ghostty_wasm_alloc_u8_array(cellBufferSize);
    this.cellBuffer = new Uint8Array(
      exports.memory.buffer,
      this.cellBufferPtr,
      cellBufferSize
    );
  }

  /**
   * Write data to the terminal (parses VT sequences)
   */
  write(data: string | Uint8Array) {
    const exports = getExports();

    let bytes: Uint8Array;
    if (typeof data === "string") {
      bytes = this.encoder.encode(data);
    } else {
      bytes = data;
    }

    // Handle large writes by chunking
    const chunkSize = 4096;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const chunk = bytes.subarray(offset, offset + chunkSize);

      // Refresh view in case memory grew
      if (this.writeBuffer.buffer !== exports.memory.buffer) {
        this.writeBuffer = new Uint8Array(
          exports.memory.buffer,
          this.writeBufferPtr,
          chunkSize
        );
      }

      this.writeBuffer.set(chunk);
      exports.ghostty_terminal_write(this.ptr, this.writeBufferPtr, chunk.length);
    }
  }

  /**
   * Update render state. Call once per frame.
   * Returns dirty state: None, Partial, or Full
   */
  update(): DirtyState {
    const exports = getExports();
    return exports.ghostty_render_state_update(this.ptr) as DirtyState;
  }

  /**
   * Get cursor position
   */
  getCursor(): { x: number; y: number; visible: boolean } {
    const exports = getExports();
    return {
      x: exports.ghostty_render_state_get_cursor_x(this.ptr),
      y: exports.ghostty_render_state_get_cursor_y(this.ptr),
      visible: exports.ghostty_render_state_get_cursor_visible(this.ptr),
    };
  }

  /**
   * Get default background color as 0xRRGGBB
   */
  getBgColor(): number {
    return getExports().ghostty_render_state_get_bg_color(this.ptr);
  }

  /**
   * Get default foreground color as 0xRRGGBB
   */
  getFgColor(): number {
    return getExports().ghostty_render_state_get_fg_color(this.ptr);
  }

  /**
   * Check if a row is dirty
   */
  isRowDirty(y: number): boolean {
    return getExports().ghostty_render_state_is_row_dirty(this.ptr, y);
  }

  /**
   * Mark render state as clean (call after rendering)
   */
  markClean() {
    getExports().ghostty_render_state_mark_clean(this.ptr);
  }

  /**
   * Get all viewport cells. Returns a flat array of cells.
   */
  getViewport(): Cell[] {
    const exports = getExports();

    // Refresh buffer view in case memory grew
    if (this.cellBuffer.buffer !== exports.memory.buffer) {
      this.cellBuffer = new Uint8Array(
        exports.memory.buffer,
        this.cellBufferPtr,
        this._cols * this._rows * CELL_SIZE
      );
    }

    const count = exports.ghostty_render_state_get_viewport(
      this.ptr,
      this.cellBufferPtr,
      this._cols * this._rows
    );

    if (count < 0) {
      throw new Error("Failed to get viewport");
    }

    // Parse cells from buffer
    const cells: Cell[] = new Array(count);
    const view = new DataView(this.cellBuffer.buffer, this.cellBufferPtr);

    for (let i = 0; i < count; i++) {
      const offset = i * CELL_SIZE;
      cells[i] = {
        codepoint: view.getUint32(offset, true),
        fgR: view.getUint8(offset + 4),
        fgG: view.getUint8(offset + 5),
        fgB: view.getUint8(offset + 6),
        bgR: view.getUint8(offset + 7),
        bgG: view.getUint8(offset + 8),
        bgB: view.getUint8(offset + 9),
        flags: view.getUint8(offset + 10),
        width: view.getUint8(offset + 11),
        hyperlinkId: view.getUint16(offset + 12, true),
        graphemeLen: view.getUint8(offset + 14),
      };
    }

    return cells;
  }

  /**
   * Get raw cell buffer (for direct access)
   */
  getViewportRaw(): { buffer: Uint8Array; count: number } {
    const exports = getExports();

    // Refresh buffer view in case memory grew
    if (this.cellBuffer.buffer !== exports.memory.buffer) {
      this.cellBuffer = new Uint8Array(
        exports.memory.buffer,
        this.cellBufferPtr,
        this._cols * this._rows * CELL_SIZE
      );
    }

    const count = exports.ghostty_render_state_get_viewport(
      this.ptr,
      this.cellBufferPtr,
      this._cols * this._rows
    );

    return { buffer: this.cellBuffer, count };
  }

  /**
   * Check if alternate screen is active
   */
  isAlternateScreen(): boolean {
    return getExports().ghostty_terminal_is_alternate_screen(this.ptr);
  }

  /**
   * Check if mouse tracking is enabled
   */
  hasMouseTracking(): boolean {
    return getExports().ghostty_terminal_has_mouse_tracking(this.ptr);
  }
}

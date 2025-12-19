/**
 * Terminal Adapter for xterm-pty Master
 *
 * This adapter implements the minimal interface that xterm-pty's Master class
 * expects from an xterm.js Terminal, allowing us to use xterm-pty with our
 * Ghostty-based terminal.
 *
 * The Master class expects:
 * - write(data: Uint8Array, callback?: () => void): Write data to display
 * - onData(listener): Event for user keyboard input
 * - onBinary(listener): Event for binary data (mouse reports)
 * - onResize(listener): Event for terminal resize
 */

interface IDisposable {
  dispose(): void;
}

export interface TerminalSize {
  cols: number;
  rows: number;
}

/**
 * Adapter that bridges our Ghostty terminal to xterm-pty's Master
 */
export class GhosttyTerminalAdapter {
  private dataListeners = new Set<(data: string) => void>();
  private binaryListeners = new Set<(data: string) => void>();
  private resizeListeners = new Set<(size: TerminalSize) => void>();

  private _onOutputCallback: ((data: string) => void) | null = null;
  private _currentSize: TerminalSize;

  constructor(cols: number, rows: number) {
    this._currentSize = { cols, rows };
  }

  /**
   * Set the callback for terminal output (called by Master when Vim writes output)
   */
  setOutputCallback(callback: (data: string) => void): void {
    this._onOutputCallback = callback;
  }

  /**
   * Called by Master to write data to the terminal display.
   * This is Vim's output that needs to be rendered.
   */
  write(data: Uint8Array, callback?: () => void): void {
    if (this._onOutputCallback) {
      const text = new TextDecoder().decode(data);
      this._onOutputCallback(text);
    }
    // Call the callback to signal we've consumed the data
    callback?.();
  }

  /**
   * Subscribe to user keyboard input events.
   * Master uses this to forward input to the LineDiscipline.
   */
  onData(listener: (data: string) => void): IDisposable {
    this.dataListeners.add(listener);
    return {
      dispose: () => this.dataListeners.delete(listener),
    };
  }

  /**
   * Subscribe to binary data events (mouse reports, etc).
   * Master uses this to forward binary input to the LineDiscipline.
   */
  onBinary(listener: (data: string) => void): IDisposable {
    this.binaryListeners.add(listener);
    return {
      dispose: () => this.binaryListeners.delete(listener),
    };
  }

  /**
   * Subscribe to terminal resize events.
   * Master uses this to notify the Slave of size changes.
   */
  onResize(listener: (size: TerminalSize) => void): IDisposable {
    this.resizeListeners.add(listener);
    // Immediately notify of current size
    listener(this._currentSize);
    return {
      dispose: () => this.resizeListeners.delete(listener),
    };
  }

  // ============= Methods called from our terminal =============

  /**
   * Send user keyboard input to the PTY.
   * Called from our keyboard handler when user types.
   */
  sendInput(data: string): void {
    this.dataListeners.forEach((listener) => listener(data));
  }

  /**
   * Send binary data to the PTY.
   * Used for mouse reports in certain modes.
   */
  sendBinary(data: string): void {
    this.binaryListeners.forEach((listener) => listener(data));
  }

  /**
   * Notify that the terminal has been resized.
   * Called when our terminal dimensions change.
   */
  resize(cols: number, rows: number): void {
    this._currentSize = { cols, rows };
    this.resizeListeners.forEach((listener) => listener(this._currentSize));
  }

  /**
   * Get current terminal size
   */
  get size(): TerminalSize {
    return { ...this._currentSize };
  }
}

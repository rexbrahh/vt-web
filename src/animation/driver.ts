/**
 * Animation Driver
 *
 * Drives frame-by-frame animations for the terminal.
 */

import { Terminal } from "../ghostty.ts";
import type { WebGPURenderer } from "../renderer/webgpu.ts";

export interface AnimationOptions {
  loop?: boolean;
  fps?: number;
}

/**
 * Simple frame animation driver
 * Plays a sequence of frames at a fixed FPS
 */
export class FrameAnimator {
  private terminal: Terminal;
  private renderer: WebGPURenderer;
  private frames: string[];
  private options: Required<AnimationOptions>;

  private frameIndex = 0;
  private lastFrameTime = 0;
  private running = false;
  private animationId: number | null = null;

  private encoder = new TextEncoder();
  private clearSeq = this.encoder.encode("\x1b[2J\x1b[H");

  constructor(
    terminal: Terminal,
    renderer: WebGPURenderer,
    frames: string[],
    options: AnimationOptions = {}
  ) {
    this.terminal = terminal;
    this.renderer = renderer;
    this.frames = frames;
    this.options = {
      loop: options.loop ?? true,
      fps: options.fps ?? 14,
    };
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastFrameTime = performance.now();
    this.tick();
  }

  stop() {
    this.running = false;
    if (this.animationId !== null) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
  }

  reset() {
    this.frameIndex = 0;
  }

  private tick = () => {
    if (!this.running) return;

    const now = performance.now();
    const interval = 1000 / this.options.fps;

    if (now - this.lastFrameTime >= interval) {
      this.lastFrameTime = now;
      this.renderFrame();
    }

    this.animationId = requestAnimationFrame(this.tick);
  };

  private renderFrame() {
    const frame = this.frames[this.frameIndex];
    if (!frame) return;

    // Clear screen and write frame
    this.terminal.write(this.clearSeq);
    this.terminal.write(frame);

    // Update render state and render
    this.terminal.update();
    const cells = this.terminal.getViewport();
    this.renderer.render(cells, this.terminal.cols, this.terminal.rows);
    this.terminal.markClean();

    // Advance frame
    this.frameIndex++;
    if (this.frameIndex >= this.frames.length) {
      if (this.options.loop) {
        this.frameIndex = 0;
      } else {
        this.stop();
      }
    }
  }
}

/**
 * Asciicast Player
 * Plays asciicast v2 format recordings
 */
export interface AsciicastHeader {
  version: number;
  width: number;
  height: number;
  timestamp?: number;
  title?: string;
  env?: Record<string, string>;
}

export interface AsciicastEvent {
  time: number;
  type: "o" | "i" | "m" | "r";
  data: string;
}

export class AsciicastPlayer {
  private terminal: Terminal;
  private renderer: WebGPURenderer;
  private header: AsciicastHeader | null = null;
  private events: AsciicastEvent[] = [];
  private options: Required<AnimationOptions>;

  private eventIndex = 0;
  private startTime = 0;
  private running = false;
  private animationId: number | null = null;

  constructor(
    terminal: Terminal,
    renderer: WebGPURenderer,
    options: AnimationOptions = {}
  ) {
    this.terminal = terminal;
    this.renderer = renderer;
    this.options = {
      loop: options.loop ?? true,
      fps: options.fps ?? 60,
    };
  }

  /**
   * Load asciicast from URL
   */
  async loadUrl(url: string) {
    const response = await fetch(url);
    const text = await response.text();
    this.parse(text);
  }

  /**
   * Load asciicast from string
   */
  load(content: string) {
    this.parse(content);
  }

  private parse(content: string) {
    const lines = content.trim().split("\n");
    if (lines.length === 0) {
      throw new Error("Empty asciicast");
    }

    // First line is header
    this.header = JSON.parse(lines[0]!) as AsciicastHeader;

    // Resize terminal to match recording
    if (this.header.width && this.header.height) {
      this.terminal.resize(this.header.width, this.header.height);
    }

    // Parse events
    this.events = [];
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i]!.trim();
      if (!line) continue;

      try {
        const parsed = JSON.parse(line) as [number, string, string];
        this.events.push({
          time: parsed[0],
          type: parsed[1] as "o" | "i",
          data: parsed[2],
        });
      } catch {
        console.warn(`Failed to parse asciicast line ${i}: ${line}`);
      }
    }
  }

  /**
   * Get the duration of the recording in seconds
   */
  getDuration(): number {
    if (this.events.length === 0) return 0;
    return this.events[this.events.length - 1]!.time;
  }

  start() {
    if (this.running) return;
    if (this.events.length === 0) {
      console.warn("No events to play");
      return;
    }

    this.running = true;
    this.startTime = performance.now() / 1000;
    this.tick();
  }

  stop() {
    this.running = false;
    if (this.animationId !== null) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
  }

  reset() {
    this.eventIndex = 0;
    this.terminal.write("\x1b[2J\x1b[H"); // Clear screen
  }

  private tick = () => {
    if (!this.running) return;

    const elapsed = performance.now() / 1000 - this.startTime;

    // Process events up to current time
    let changed = false;
    while (
      this.eventIndex < this.events.length &&
      this.events[this.eventIndex]!.time <= elapsed
    ) {
      const event = this.events[this.eventIndex]!;
      if (event.type === "o") {
        this.terminal.write(event.data);
        changed = true;
      }
      this.eventIndex++;
    }

    // Render if changed
    if (changed) {
      this.terminal.update();
      const cells = this.terminal.getViewport();
      this.renderer.render(cells, this.terminal.cols, this.terminal.rows);
      this.terminal.markClean();
    }

    // Check if finished
    if (this.eventIndex >= this.events.length) {
      if (this.options.loop) {
        this.reset();
        this.startTime = performance.now() / 1000;
      } else {
        this.stop();
        return;
      }
    }

    this.animationId = requestAnimationFrame(this.tick);
  };
}

/**
 * Generate asciicast format from frames
 */
export function framesToAsciicast(
  frames: string[],
  width: number,
  height: number,
  fps: number = 14
): string {
  const delay = 1 / fps;
  const header: AsciicastHeader = { version: 2, width, height };

  let content = JSON.stringify(header) + "\n";

  for (let i = 0; i < frames.length; i++) {
    const time = i * delay;
    const data = "\x1b[2J\x1b[H" + frames[i]; // Clear + home + frame
    const event: [number, string, string] = [time, "o", data];
    content += JSON.stringify(event) + "\n";
  }

  return content;
}

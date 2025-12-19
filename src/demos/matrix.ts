/**
 * Matrix Rain Animation
 * Procedurally generates "digital rain" effect like The Matrix
 */

import { Terminal } from "../ghostty.ts";
import type { WebGPURenderer } from "../renderer/webgpu.ts";

const GREEN = "\x1b[32m";
const BRIGHT_GREEN = "\x1b[92m";
const DIM_GREEN = "\x1b[2;32m";
const RESET = "\x1b[0m";

// Characters for the rain (katakana-like + numbers)
const CHARS =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@#$%^&*()_+-=[]{}|;':\",./<>?";

interface Drop {
  x: number;
  y: number;
  speed: number;
  length: number;
  chars: string[];
}

export class MatrixAnimation {
  private terminal: Terminal;
  private renderer: WebGPURenderer;
  private drops: Drop[] = [];
  private running = false;
  private animationId: number | null = null;
  private lastTime = 0;

  private screen: string[][] = [];

  constructor(terminal: Terminal, renderer: WebGPURenderer) {
    this.terminal = terminal;
    this.renderer = renderer;
    this.initDrops();
  }

  private initDrops() {
    const cols = this.terminal.cols;
    const rows = this.terminal.rows;

    // Initialize screen buffer
    this.screen = [];
    for (let y = 0; y < rows; y++) {
      this.screen.push(new Array(cols).fill(" "));
    }

    // Create initial drops
    this.drops = [];
    for (let x = 0; x < cols; x++) {
      if (Math.random() < 0.4) {
        this.drops.push(this.createDrop(x));
      }
    }
  }

  private createDrop(x: number): Drop {
    const length = Math.floor(Math.random() * 15) + 5;
    const chars: string[] = [];
    for (let i = 0; i < length; i++) {
      chars.push(CHARS[Math.floor(Math.random() * CHARS.length)]!);
    }
    return {
      x,
      y: -length,
      speed: Math.random() * 0.5 + 0.3,
      length,
      chars,
    };
  }

  private randomChar(): string {
    return CHARS[Math.floor(Math.random() * CHARS.length)]!;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.tick();
  }

  stop() {
    this.running = false;
    if (this.animationId !== null) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
  }

  private tick = () => {
    if (!this.running) return;

    const now = performance.now();
    const delta = (now - this.lastTime) / 1000;
    this.lastTime = now;

    this.update(delta);
    this.render();

    this.animationId = requestAnimationFrame(this.tick);
  };

  private update(_delta: number) {
    const rows = this.terminal.rows;
    const cols = this.terminal.cols;

    // Clear screen buffer
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        this.screen[y]![x] = " ";
      }
    }

    // Update drops
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const drop = this.drops[i]!;
      drop.y += drop.speed;

      // Occasionally mutate a character
      if (Math.random() < 0.1) {
        const idx = Math.floor(Math.random() * drop.chars.length);
        drop.chars[idx] = this.randomChar();
      }

      // Draw drop to screen buffer
      for (let j = 0; j < drop.length; j++) {
        const y = Math.floor(drop.y) - j;
        if (y >= 0 && y < rows) {
          this.screen[y]![drop.x] = drop.chars[j]!;
        }
      }

      // Remove drop if fully off screen
      if (drop.y - drop.length > rows) {
        this.drops.splice(i, 1);
        // Spawn new drop at top
        if (Math.random() < 0.3) {
          this.drops.push(this.createDrop(drop.x));
        }
      }
    }

    // Randomly spawn new drops
    for (let x = 0; x < cols; x++) {
      const hasDropInColumn = this.drops.some((d) => d.x === x && d.y < 5);
      if (!hasDropInColumn && Math.random() < 0.01) {
        this.drops.push(this.createDrop(x));
      }
    }
  }

  private render() {
    const rows = this.terminal.rows;
    const cols = this.terminal.cols;

    // Build ANSI output
    let output = "\x1b[2J\x1b[H"; // Clear + home

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const char = this.screen[y]![x]!;
        if (char === " ") {
          output += " ";
        } else {
          // Check if this is a "head" (brightest)
          const isHead = this.drops.some(
            (d) => d.x === x && Math.floor(d.y) === y
          );
          if (isHead) {
            output += BRIGHT_GREEN + char + RESET;
          } else {
            // Dim based on position in trail
            const drop = this.drops.find((d) => d.x === x);
            if (drop && y > drop.y - 3) {
              output += GREEN + char + RESET;
            } else {
              output += DIM_GREEN + char + RESET;
            }
          }
        }
      }
      if (y < rows - 1) output += "\n";
    }

    this.terminal.write(output);
    this.terminal.update();
    const cells = this.terminal.getViewport();
    this.renderer.render(cells, this.terminal.cols, this.terminal.rows);
    this.terminal.markClean();
  }
}

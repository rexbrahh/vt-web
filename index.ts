/**
 * Main entry point for the libghostty-vt Web Demo
 *
 * Interactive terminal with virtual filesystem, shell commands, and Vim editor
 */

import { init, Terminal } from "./src/ghostty.ts";
import { WebGPURenderer } from "./src/renderer/webgpu.ts";
import { Shell } from "./src/shell/shell.ts";
import { loadVim, getVimInstance } from "./src/vim/loader.ts";

// Callback to be invoked when Vim exits (set by launchVim)
let onVimExitCallback: (() => void) | null = null;

// Handle Emscripten's ExitStatus exception gracefully
// When a WASM program calls exit(), Emscripten throws an ExitStatus exception
// This is expected behavior for Vim when user types :q
function handleEmscriptenExit(reason: any): boolean {
  // Check for ExitStatus by name or constructor name
  const isExitStatus =
    reason?.name === "ExitStatus" ||
    reason?.constructor?.name === "ExitStatus" ||
    (reason?.message && reason.message.includes("Program terminated with exit"));

  if (isExitStatus) {
    // This is a normal program exit, not an error
    // Trigger Vim exit cleanup if callback is set
    if (onVimExitCallback) {
      const callback = onVimExitCallback;
      onVimExitCallback = null;
      // Use setTimeout to ensure this runs after the current call stack
      setTimeout(callback, 0);
    }
    return true;
  }
  return false;
}

window.addEventListener("unhandledrejection", (event) => {
  if (handleEmscriptenExit(event.reason)) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
});

// Also catch synchronous errors
window.addEventListener("error", (event) => {
  if (handleEmscriptenExit(event.error)) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
});

// State
let terminal: Terminal | null = null;
let renderer: WebGPURenderer | null = null;
let shell: Shell | null = null;
let animationId: number | null = null;
let inputBuffer = "";
let isExecuting = false;
let cursorPosition = 0;

// Mode: 'shell' or 'vim'
type Mode = "shell" | "vim";
let currentMode: Mode = "shell";

// UI Elements
const canvas = document.getElementById("terminal-canvas") as HTMLCanvasElement;
const errorEl = document.getElementById("error") as HTMLDivElement;

function showError(msg: string) {
  errorEl.textContent = msg;
  errorEl.style.display = "block";
}

function getCanvasSize(): { width: number; height: number } {
  const container = canvas.parentElement!;
  return {
    width: container.clientWidth,
    height: container.clientHeight,
  };
}

let debugCursorLogged = false;
function renderFrame() {
  if (!terminal || !renderer) return;

  terminal.update();

  // Update cursor position from terminal state
  const cursor = terminal.getCursor();
  if (!debugCursorLogged) {
    console.log("[Debug] Cursor position:", cursor);
    debugCursorLogged = true;
  }
  renderer.setCursor(cursor.x, cursor.y, cursor.visible);

  const cells = terminal.getViewport();
  renderer.render(cells, terminal.cols, terminal.rows);
  terminal.markClean();
}

function startRenderLoop() {
  if (animationId !== null) return;

  function loop() {
    renderFrame();
    animationId = requestAnimationFrame(loop);
  }
  loop();
}

function printPrompt() {
  if (!terminal || !shell) return;
  terminal.write("\r\n" + shell.getPrompt());
}

function printWelcome() {
  if (!terminal) return;

  const lines = [
    "\x1b[1;36m╔════════════════════════════════════════════════════════════╗",
    "║         libghostty-vt + WebGPU Terminal Demo               ║",
    "╚════════════════════════════════════════════════════════════╝\x1b[0m",
    "",
    "\x1b[33mWelcome to the Ghostty Web Terminal!\x1b[0m",
    "",
    "This is a demo of libghostty-vt running in the browser via WebAssembly.",
    "You have a virtual filesystem with sample files to explore.",
    "",
    "\x1b[36mQuick Start:\x1b[0m",
    "  ls                         - List files",
    "  cat welcome.txt            - View file contents",
    "  vim welcome.txt            - Edit file with Vim",
    "  cd projects                - Change directory",
    "  curl ascii.live/parrot     - Party parrot animation!",
    "  help                       - Show all commands",
    "",
    "\x1b[90mPress Ctrl+C to stop animations | :q to exit Vim\x1b[0m",
  ];

  terminal.write(lines.join("\r\n"));
}

/**
 * Refresh the current input line (for history navigation, cursor movement)
 */
function refreshInputLine() {
  if (!terminal || !shell) return;

  terminal.write("\r\x1b[K");
  terminal.write(shell.getPrompt() + inputBuffer);

  const moveBack = inputBuffer.length - cursorPosition;
  if (moveBack > 0) {
    terminal.write(`\x1b[${moveBack}D`);
  }
}

async function executeCommand(cmd: string) {
  if (!terminal || !shell) return;

  isExecuting = true;

  try {
    await shell.execute(cmd);
  } finally {
    isExecuting = false;
    if (currentMode === "shell") {
      printPrompt();
    }
  }
}

/**
 * Launch Vim editor
 */
async function launchVim(filePath: string | null): Promise<void> {
  if (!terminal || !shell || !renderer) return;

  const cellSize = renderer.getCellSize();
  const { width, height } = getCanvasSize();
  const cols = Math.floor(width / cellSize.width);
  const rows = Math.floor(height / cellSize.height);

  currentMode = "vim";

  terminal.write("\r\n\x1b[33mLoading Vim...\x1b[0m");

  // Set up exit callback for when Emscripten throws ExitStatus
  const handleVimExit = () => {
    currentMode = "shell";
    onVimExitCallback = null;
    if (terminal) {
      // Clear the screen and redraw
      terminal.write("\x1b[2J\x1b[H"); // Clear screen and move cursor to top-left
      printWelcome();
      printPrompt();
    }
  };

  onVimExitCallback = handleVimExit;

  try {
    await loadVim({
      cols,
      rows,
      file: filePath ?? undefined,
      virtualFS: shell.getFS(),
      onOutput: (data: string) => {
        if (!terminal) return;
        // Convert \n to \r\n for proper display
        const text = data.replace(/(?<!\r)\n/g, "\r\n");
        terminal.write(text);
      },
      onExit: handleVimExit,
    });
  } catch (e) {
    console.error("Failed to launch Vim:", e);
    currentMode = "shell";
    if (terminal) {
      terminal.write(`\r\n\x1b[31mFailed to launch Vim: ${e}\x1b[0m\r\n`);
    }
    throw e;
  }
}

/**
 * Handle keyboard input in shell mode
 */
function handleShellKeyDown(e: KeyboardEvent) {
  if (!terminal || !shell) return;

  // Ctrl+C to abort
  if (e.ctrlKey && e.key === "c") {
    if (shell.abort()) {
      // Streaming was aborted
    } else {
      terminal.write("^C");
      inputBuffer = "";
      cursorPosition = 0;
      printPrompt();
    }
    e.preventDefault();
    return;
  }

  // Ctrl+L to clear screen
  if (e.ctrlKey && e.key === "l") {
    terminal.write("\x1b[2J\x1b[H");
    terminal.write(shell.getPrompt() + inputBuffer);
    e.preventDefault();
    return;
  }

  // Ignore keypresses while executing (except Ctrl+C)
  if (isExecuting) {
    e.preventDefault();
    return;
  }

  // Handle special keys
  if (e.key === "Enter") {
    terminal.write("\r\n");
    const cmd = inputBuffer;
    inputBuffer = "";
    cursorPosition = 0;
    executeCommand(cmd);
    e.preventDefault();
  } else if (e.key === "Backspace") {
    if (cursorPosition > 0) {
      inputBuffer = inputBuffer.slice(0, cursorPosition - 1) + inputBuffer.slice(cursorPosition);
      cursorPosition--;
      refreshInputLine();
    }
    e.preventDefault();
  } else if (e.key === "Delete") {
    if (cursorPosition < inputBuffer.length) {
      inputBuffer = inputBuffer.slice(0, cursorPosition) + inputBuffer.slice(cursorPosition + 1);
      refreshInputLine();
    }
    e.preventDefault();
  } else if (e.key === "ArrowLeft") {
    if (cursorPosition > 0) {
      cursorPosition--;
      terminal.write("\x1b[D");
    }
    e.preventDefault();
  } else if (e.key === "ArrowRight") {
    if (cursorPosition < inputBuffer.length) {
      cursorPosition++;
      terminal.write("\x1b[C");
    }
    e.preventDefault();
  } else if (e.key === "ArrowUp") {
    const prev = shell.historyUp();
    if (prev !== null) {
      inputBuffer = prev;
      cursorPosition = inputBuffer.length;
      refreshInputLine();
    }
    e.preventDefault();
  } else if (e.key === "ArrowDown") {
    const next = shell.historyDown();
    if (next !== null) {
      inputBuffer = next;
      cursorPosition = inputBuffer.length;
      refreshInputLine();
    }
    e.preventDefault();
  } else if (e.key === "Home" || (e.ctrlKey && e.key === "a")) {
    if (cursorPosition > 0) {
      terminal.write(`\x1b[${cursorPosition}D`);
      cursorPosition = 0;
    }
    e.preventDefault();
  } else if (e.key === "End" || (e.ctrlKey && e.key === "e")) {
    const moveRight = inputBuffer.length - cursorPosition;
    if (moveRight > 0) {
      terminal.write(`\x1b[${moveRight}C`);
      cursorPosition = inputBuffer.length;
    }
    e.preventDefault();
  } else if (e.ctrlKey && e.key === "u") {
    inputBuffer = inputBuffer.slice(cursorPosition);
    cursorPosition = 0;
    refreshInputLine();
    e.preventDefault();
  } else if (e.ctrlKey && e.key === "k") {
    inputBuffer = inputBuffer.slice(0, cursorPosition);
    refreshInputLine();
    e.preventDefault();
  } else if (e.ctrlKey && e.key === "w") {
    const beforeCursor = inputBuffer.slice(0, cursorPosition);
    const afterCursor = inputBuffer.slice(cursorPosition);
    const lastSpace = beforeCursor.trimEnd().lastIndexOf(" ");
    const newBefore = lastSpace >= 0 ? beforeCursor.slice(0, lastSpace + 1) : "";
    inputBuffer = newBefore + afterCursor;
    cursorPosition = newBefore.length;
    refreshInputLine();
    e.preventDefault();
  } else if (e.key === "Tab") {
    const completions = shell.complete(inputBuffer);
    if (completions.length === 1) {
      const parts = inputBuffer.split(/\s+/);
      parts[parts.length - 1] = completions[0]!;
      inputBuffer = parts.join(" ");
      cursorPosition = inputBuffer.length;
      refreshInputLine();
    } else if (completions.length > 1) {
      terminal.write("\r\n" + completions.join("  ") + "\r\n");
      terminal.write(shell.getPrompt() + inputBuffer);
    }
    e.preventDefault();
  } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
    inputBuffer =
      inputBuffer.slice(0, cursorPosition) + e.key + inputBuffer.slice(cursorPosition);
    cursorPosition++;

    const rest = inputBuffer.slice(cursorPosition - 1);
    terminal.write(rest);
    if (rest.length > 1) {
      terminal.write(`\x1b[${rest.length - 1}D`);
    }
    e.preventDefault();
  }
}

/**
 * Handle keyboard input in Vim mode
 */
function handleVimKeyDown(e: KeyboardEvent) {
  const vim = getVimInstance();
  if (!vim || !vim.isRunning) {
    currentMode = "shell";
    return;
  }

  e.preventDefault();

  // Convert key events to terminal input
  let input = "";

  if (e.ctrlKey && e.key.length === 1) {
    // Ctrl+key -> ASCII control character
    const code = e.key.toUpperCase().charCodeAt(0) - 64;
    if (code > 0 && code < 32) {
      input = String.fromCharCode(code);
    }
  } else if (e.key === "Escape") {
    input = "\x1b";
  } else if (e.key === "Enter") {
    input = "\r";
  } else if (e.key === "Backspace") {
    input = "\x7f";
  } else if (e.key === "Tab") {
    input = "\t";
  } else if (e.key === "ArrowUp") {
    input = "\x1b[A";
  } else if (e.key === "ArrowDown") {
    input = "\x1b[B";
  } else if (e.key === "ArrowRight") {
    input = "\x1b[C";
  } else if (e.key === "ArrowLeft") {
    input = "\x1b[D";
  } else if (e.key === "Home") {
    input = "\x1b[H";
  } else if (e.key === "End") {
    input = "\x1b[F";
  } else if (e.key === "PageUp") {
    input = "\x1b[5~";
  } else if (e.key === "PageDown") {
    input = "\x1b[6~";
  } else if (e.key === "Insert") {
    input = "\x1b[2~";
  } else if (e.key === "Delete") {
    input = "\x1b[3~";
  } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
    input = e.key;
  }

  if (input) {
    vim.sendInput(input);
  }
}

/**
 * Main keyboard handler - routes to shell or vim
 */
function handleKeyDown(e: KeyboardEvent) {
  if (currentMode === "vim") {
    handleVimKeyDown(e);
  } else {
    handleShellKeyDown(e);
  }
}

async function initDemo() {
  // Check WebGPU support
  if (!navigator.gpu) {
    showError(
      "WebGPU is not supported in your browser. Please try Chrome 113+ or Edge 113+.",
    );
    return;
  }

  try {
    // Get initial size
    const { width, height } = getCanvasSize();
    canvas.width = width;
    canvas.height = height;

    // Initialize renderer
    renderer = await WebGPURenderer.create(canvas, {
      fontSize: 14,
      fontFamily: '"JetBrains Mono", "Fira Code", "SF Mono", Consolas, monospace',
      bgColor: 0x1a1b26,
      fgColor: 0xc0caf5,
    });

    // Initialize WASM module
    await init("/wasm/ghostty-vt.wasm");

    // Calculate terminal dimensions based on cell size
    const cellSize = renderer.getCellSize();
    const cols = Math.floor(width / cellSize.width);
    const rows = Math.floor(height / cellSize.height);

    // Create terminal
    terminal = new Terminal(cols, rows);

    // Create shell with output callback and Vim launch callback
    shell = new Shell(
      (output) => {
        if (!terminal) return;
        const text = output.text.replace(/(?<!\r)\n/g, "\r\n");
        terminal.write(text);
      },
      launchVim,
    );

    // Start render loop and cursor blink
    startRenderLoop();
    renderer.startCursorBlink();

    // Print welcome message
    printWelcome();
    printPrompt();

    // Focus canvas and add keyboard handler
    canvas.tabIndex = 0;
    canvas.focus();
    canvas.addEventListener("keydown", handleKeyDown);
    canvas.addEventListener("click", () => canvas.focus());
  } catch (err) {
    console.error("Initialization failed:", err);
    showError(`Initialization failed: ${err}`);
  }
}

// Handle window resize
function handleResize() {
  if (!renderer || !terminal) return;

  const { width, height } = getCanvasSize();
  canvas.width = width;
  canvas.height = height;
  renderer.resize(width, height);

  const cellSize = renderer.getCellSize();
  const cols = Math.floor(width / cellSize.width);
  const rows = Math.floor(height / cellSize.height);
  terminal.resize(cols, rows);

  // Resize Vim if running
  const vim = getVimInstance();
  if (vim?.isRunning) {
    vim.resize(cols, rows);
  }
}

window.addEventListener("resize", handleResize);

// Start!
initDemo();

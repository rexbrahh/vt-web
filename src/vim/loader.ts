/**
 * Vim WASM Loader
 *
 * Loads and initializes Vim WASM with PTY support for the Ghostty terminal.
 * Uses xterm-pty to provide proper terminal emulation between Vim and our terminal.
 *
 * The key insight is that xterm-pty's Master class expects an xterm.js Terminal,
 * but we use Ghostty. So we create a GhosttyTerminalAdapter that implements the
 * minimal interface that Master expects, then call master.activate(adapter).
 */

import { openpty } from "xterm-pty";
import type { VirtualFS } from "../fs/virtualfs";
import { GhosttyTerminalAdapter } from "./terminal-adapter";

// Types for the Emscripten module
interface EmscriptenFS {
  writeFile(path: string, data: string | Uint8Array): void;
  readFile(path: string, opts?: { encoding?: "utf8" | "binary" }): string | Uint8Array;
  mkdir(path: string): void;
  readdir(path: string): string[];
  stat(path: string): { isDirectory(): boolean };
  unlink(path: string): void;
  rmdir(path: string): void;
}

interface VimModule {
  FS: EmscriptenFS;
}

type Master = ReturnType<typeof openpty>["master"];
type Slave = ReturnType<typeof openpty>["slave"];

export interface VimInstance {
  module: VimModule;
  slave: Slave;
  adapter: GhosttyTerminalAdapter;
  sendInput(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  destroy(): void;
  isRunning: boolean;
}

export interface VimOptions {
  cols: number;
  rows: number;
  onOutput: (data: string) => void;
  onExit: () => void;
  virtualFS?: VirtualFS;
  file?: string;
}

let vimLoading = false;
let vimInstance: VimInstance | null = null;

/**
 * Check if Vim is currently running
 */
export function isVimRunning(): boolean {
  return vimInstance?.isRunning ?? false;
}

/**
 * Get the current Vim instance
 */
export function getVimInstance(): VimInstance | null {
  return vimInstance;
}

/**
 * Load Vim WASM and return an interface to control it
 */
export async function loadVim(options: VimOptions): Promise<VimInstance> {
  if (vimLoading) {
    throw new Error("Vim is already loading");
  }
  if (vimInstance?.isRunning) {
    throw new Error("Vim is already running");
  }

  vimLoading = true;

  try {
    const { cols, rows, onOutput, onExit } = options;

    // Create PTY pair using xterm-pty
    const { master, slave } = openpty();

    // Create our terminal adapter that implements the xterm.js interface
    // that the Master class expects
    const adapter = new GhosttyTerminalAdapter(cols, rows);

    // Set up the output callback - this is called when Vim produces output
    adapter.setOutputCallback(onOutput);

    // CRITICAL: Activate the master with our adapter
    // This sets up the data flow:
    // - adapter.onData -> master -> lineDiscipline -> slave -> Vim (input)
    // - Vim -> slave -> lineDiscipline -> master -> adapter.write (output)
    (master as any).activate(adapter);

    // Status callback
    const setStatus = (status: string) => {
      if (status) {
        console.log("[Vim]", status);
      }
    };

    setStatus("Loading Vim WASM...");

    // Dynamically import the Vim module
    // @ts-expect-error - Vim module is loaded dynamically
    const createVimModule = (await import("/wasm/vim-core.js")).default;

    setStatus("Initializing Vim...");

    // Build arguments array for Vim
    // We use -c "edit file" to open the file AFTER Vim starts, so we can sync files first
    const vimArgs: string[] = [];
    let efsPath: string | null = null;
    if (options.file) {
      // Convert path from our VFS to Emscripten path
      efsPath = options.file.replace(/^\/home\/guest/, "/home/web_user");
      // Use -c to execute edit command after startup
      vimArgs.push("-c", `edit ${efsPath}`);
    }

    // Create the Emscripten module with PTY configuration
    // Per xterm-pty docs, we just pass pty: slave and let Emscripten handle everything
    const module: VimModule = await new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error("Vim initialization timed out"));
      }, 60000); // 60 second timeout for loading

      createVimModule({
        // File location configuration
        locateFile: (path: string) => `/wasm/${path}`,

        // PTY slave for I/O - this is what xterm-pty expects
        pty: slave,

        // Arguments to pass to main()
        arguments: vimArgs,

        // Status updates
        setStatus,

        // Handle Vim exit
        onExit: (code: number) => {
          clearTimeout(timeoutId);
          console.log("[Vim] Exited with code:", code);
          if (vimInstance) {
            vimInstance.isRunning = false;
          }
          vimInstance = null;
          onExit();
        },

        // Emscripten runtime callbacks - sync files here before resolving
        onRuntimeInitialized: function (this: VimModule) {
          clearTimeout(timeoutId);
          // Sync files NOW, before main() completes but after FS is ready
          setStatus("Syncing filesystem...");
          if (options.virtualFS && this.FS) {
            syncFilesToEmscripten(options.virtualFS, this.FS);
            console.log("[Vim] Files synced to Emscripten FS");
          }
          setStatus("Vim ready");
          resolve(this);
        },

        // Error handling
        onAbort: (reason: string) => {
          clearTimeout(timeoutId);
          console.error("[Vim] Aborted:", reason);
          if (vimInstance) {
            vimInstance.isRunning = false;
          }
          vimInstance = null;
          reject(new Error(`Vim aborted: ${reason}`));
        },

        // Tell Emscripten not to throw an exception on exit
        // This prevents "ExitStatus: Program terminated with exit(0)" errors
        quit: (status: number) => {
          console.log("[Vim] quit() called with status:", status);
          // Don't throw - let onExit handle cleanup
        },

        // Print functions for debugging
        print: (text: string) => {
          console.log("[Vim stdout]", text);
        },
        printErr: (text: string) => {
          console.error("[Vim stderr]", text);
        },
      });
    });

    // Create the instance
    const instance: VimInstance = {
      module,
      slave,
      adapter,
      isRunning: true,

      sendInput(data: string | Uint8Array) {
        if (!this.isRunning) return;

        // Send input through the adapter, which notifies the Master's listeners
        // The Master then forwards it through LineDiscipline to Slave/Vim
        const str = typeof data === "string" ? data : new TextDecoder().decode(data);
        adapter.sendInput(str);
      },

      resize(newCols: number, newRows: number) {
        // Notify the adapter of resize, which notifies Master's listeners
        // Master then notifies the Slave via notifyResize
        adapter.resize(newCols, newRows);
      },

      destroy() {
        this.isRunning = false;
        vimInstance = null;
      },
    };

    vimInstance = instance;

    // Vim is started automatically by Emscripten with the arguments we passed
    setStatus("Vim started");

    return instance;
  } finally {
    vimLoading = false;
  }
}

/**
 * Sync files from VirtualFS to Emscripten's filesystem
 */
function syncFilesToEmscripten(vfs: VirtualFS, efs: EmscriptenFS): void {
  // Create home directory structure
  try {
    efs.mkdir("/home");
  } catch {
    // Already exists
  }
  try {
    efs.mkdir("/home/web_user");
  } catch {
    // Already exists
  }

  // Sync /home/guest to /home/web_user
  syncDirectory(vfs, efs, "/home/guest", "/home/web_user");
}

/**
 * Recursively sync a directory from VirtualFS to Emscripten FS
 */
function syncDirectory(vfs: VirtualFS, efs: EmscriptenFS, vfsPath: string, efsPath: string): void {
  try {
    const entries = vfs.readdir(vfsPath);
    for (const entry of entries) {
      const vfsFull = vfsPath + "/" + entry.name;
      const efsFull = efsPath + "/" + entry.name;

      if (entry.type === "directory") {
        try {
          efs.mkdir(efsFull);
        } catch {
          // Already exists
        }
        syncDirectory(vfs, efs, vfsFull, efsFull);
      } else {
        const content = vfs.readFile(vfsFull);
        efs.writeFile(efsFull, content);
      }
    }
  } catch (e) {
    console.warn("Failed to sync directory:", vfsPath, e);
  }
}

/**
 * Sync a file from Emscripten FS back to VirtualFS
 */
export function syncFileFromEmscripten(
  efs: EmscriptenFS,
  vfs: VirtualFS,
  efsPath: string,
  vfsPath: string,
): void {
  try {
    const content = efs.readFile(efsPath, { encoding: "binary" }) as Uint8Array;
    vfs.writeFile(vfsPath, content);
  } catch (e) {
    console.warn("Failed to sync file from Emscripten:", efsPath, e);
  }
}

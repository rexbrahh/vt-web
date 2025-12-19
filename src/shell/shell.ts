/**
 * Shell - Command interpreter for the virtual terminal
 */

import { VirtualFS, VirtualFSError, getFS } from "../fs/virtualfs";
import { populateInitialFiles } from "../fs/initial-files";

export interface ShellOutput {
  text: string;
  isError?: boolean;
}

export type OutputCallback = (output: ShellOutput) => void;
export type VimLaunchCallback = (filePath: string | null) => Promise<void>;

// ANSI color codes
const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const BLUE = "\x1b[34m";
const _MAGENTA = "\x1b[35m"; // Reserved for future use
const CYAN = "\x1b[36m";

export class Shell {
  private fs: VirtualFS;
  private history: string[] = [];
  private historyIndex = -1;
  private onOutput: OutputCallback;
  private onVimLaunch: VimLaunchCallback | null = null;
  private env: Map<string, string> = new Map();
  private streamAbortController: AbortController | null = null;

  constructor(onOutput: OutputCallback, onVimLaunch?: VimLaunchCallback) {
    this.onOutput = onOutput;
    this.onVimLaunch = onVimLaunch ?? null;
    this.fs = getFS();
    populateInitialFiles(this.fs);

    // Set up environment
    this.env.set("HOME", "/home/guest");
    this.env.set("USER", "guest");
    this.env.set("SHELL", "/bin/sh");
    this.env.set("PWD", this.fs.getCwd());
  }

  /**
   * Get the current prompt string
   */
  getPrompt(): string {
    const cwd = this.fs.getCwd();
    const home = this.env.get("HOME") || "/home/guest";

    // Replace home with ~
    let displayPath = cwd;
    if (cwd === home) {
      displayPath = "~";
    } else if (cwd.startsWith(home + "/")) {
      displayPath = "~" + cwd.slice(home.length);
    }

    return `${GREEN}guest${RESET}@${CYAN}ghostty${RESET}:${BLUE}${displayPath}${RESET}$ `;
  }

  /**
   * Get prompt length (without ANSI codes) for cursor positioning
   */
  getPromptLength(): number {
    const cwd = this.fs.getCwd();
    const home = this.env.get("HOME") || "/home/guest";

    let displayPath = cwd;
    if (cwd === home) {
      displayPath = "~";
    } else if (cwd.startsWith(home + "/")) {
      displayPath = "~" + cwd.slice(home.length);
    }

    return `guest@ghostty:${displayPath}$ `.length;
  }

  /**
   * Abort any streaming operation
   */
  abort(): boolean {
    if (this.streamAbortController) {
      this.streamAbortController.abort();
      this.streamAbortController = null;
      return true;
    }
    return false;
  }

  /**
   * Execute a command
   */
  async execute(commandLine: string): Promise<void> {
    const trimmed = commandLine.trim();

    // Add to history (excluding empty and duplicate consecutive)
    if (trimmed && this.history[this.history.length - 1] !== trimmed) {
      this.history.push(trimmed);
    }
    this.historyIndex = this.history.length;

    if (!trimmed) {
      return;
    }

    // Parse command and arguments
    const parts = this.parseCommandLine(trimmed);
    if (parts.length === 0) {
      return;
    }

    const [command, ...args] = parts;

    try {
      switch (command) {
        case "ls":
          this.cmdLs(args);
          break;
        case "cd":
          this.cmdCd(args);
          break;
        case "pwd":
          this.cmdPwd();
          break;
        case "cat":
          this.cmdCat(args);
          break;
        case "mkdir":
          this.cmdMkdir(args);
          break;
        case "touch":
          this.cmdTouch(args);
          break;
        case "rm":
          this.cmdRm(args);
          break;
        case "rmdir":
          this.cmdRmdir(args);
          break;
        case "cp":
          this.cmdCp(args);
          break;
        case "mv":
          this.cmdMv(args);
          break;
        case "echo":
          this.cmdEcho(args);
          break;
        case "clear":
          this.cmdClear();
          break;
        case "help":
          this.cmdHelp();
          break;
        case "whoami":
          this.output("guest\n");
          break;
        case "hostname":
          this.output("ghostty-web\n");
          break;
        case "date":
          this.output(new Date().toString() + "\n");
          break;
        case "uname":
          this.cmdUname(args);
          break;
        case "env":
          this.cmdEnv();
          break;
        case "export":
          this.cmdExport(args);
          break;
        case "head":
          this.cmdHead(args);
          break;
        case "tail":
          this.cmdTail(args);
          break;
        case "wc":
          this.cmdWc(args);
          break;
        case "curl":
          await this.cmdCurl(args);
          break;
        case "vim":
        case "vi":
          await this.cmdVim(args);
          break;
        case "exit":
        case "logout":
          this.output("Goodbye! (But there's nowhere to go...)\n");
          break;
        default:
          this.error(`${command}: command not found\n`);
      }
    } catch (e) {
      if (e instanceof VirtualFSError) {
        this.error(`${e.message}\n`);
      } else {
        this.error(`${command}: ${e}\n`);
      }
    }

    // Update PWD
    this.env.set("PWD", this.fs.getCwd());
  }

  /**
   * Parse command line into parts (handling quotes)
   */
  private parseCommandLine(line: string): string[] {
    const parts: string[] = [];
    let current = "";
    let inQuote: string | null = null;
    let escape = false;

    for (const char of line) {
      if (escape) {
        current += char;
        escape = false;
        continue;
      }

      if (char === "\\") {
        escape = true;
        continue;
      }

      if (inQuote) {
        if (char === inQuote) {
          inQuote = null;
        } else {
          current += char;
        }
        continue;
      }

      if (char === '"' || char === "'") {
        inQuote = char;
        continue;
      }

      if (char === " " || char === "\t") {
        if (current) {
          parts.push(current);
          current = "";
        }
        continue;
      }

      current += char;
    }

    if (current) {
      parts.push(current);
    }

    return parts;
  }

  private output(text: string): void {
    this.onOutput({ text });
  }

  private error(text: string): void {
    this.onOutput({ text: `${RED}${text}${RESET}`, isError: true });
  }

  // ============ Commands ============

  private cmdLs(args: string[]): void {
    let showAll = false;
    let longFormat = false;
    const paths: string[] = [];

    for (const arg of args) {
      if (arg.startsWith("-")) {
        if (arg.includes("a")) showAll = true;
        if (arg.includes("l")) longFormat = true;
      } else {
        paths.push(arg);
      }
    }

    if (paths.length === 0) {
      paths.push(".");
    }

    for (const path of paths) {
      if (paths.length > 1) {
        this.output(`${path}:\n`);
      }

      const entries = this.fs.readdir(path);
      const filtered = showAll ? entries : entries.filter((e) => !e.name.startsWith("."));

      if (longFormat) {
        for (const entry of filtered) {
          const typeChar = entry.type === "directory" ? "d" : "-";
          const perms = this.formatPermissions(entry.mode);
          const size = entry.size.toString().padStart(8);
          const date = this.formatDate(entry.modified);
          const name =
            entry.type === "directory" ? `${BLUE}${BOLD}${entry.name}${RESET}` : entry.name;
          this.output(`${typeChar}${perms} ${size} ${date} ${name}\n`);
        }
      } else {
        const names = filtered.map((e) =>
          e.type === "directory" ? `${BLUE}${BOLD}${e.name}${RESET}` : e.name,
        );
        if (names.length > 0) {
          this.output(names.join("  ") + "\n");
        }
      }

      if (paths.length > 1) {
        this.output("\n");
      }
    }
  }

  private formatPermissions(mode: number): string {
    const r = (mode & 0o400) ? "r" : "-";
    const w = (mode & 0o200) ? "w" : "-";
    const x = (mode & 0o100) ? "x" : "-";
    return `${r}${w}${x}${r}${w}${x}${r}${w}${x}`;
  }

  private formatDate(date: Date): string {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const month = months[date.getMonth()];
    const day = date.getDate().toString().padStart(2);
    const hours = date.getHours().toString().padStart(2, "0");
    const mins = date.getMinutes().toString().padStart(2, "0");
    return `${month} ${day} ${hours}:${mins}`;
  }

  private cmdCd(args: string[]): void {
    const path = args[0] || this.env.get("HOME") || "/home/guest";
    this.fs.chdir(path);
  }

  private cmdPwd(): void {
    this.output(this.fs.getCwd() + "\n");
  }

  private cmdCat(args: string[]): void {
    if (args.length === 0) {
      this.error("cat: missing file operand\n");
      return;
    }

    for (const path of args) {
      const content = this.fs.readTextFile(path);
      this.output(content);
      // Ensure trailing newline
      if (!content.endsWith("\n")) {
        this.output("\n");
      }
    }
  }

  private cmdMkdir(args: string[]): void {
    let recursive = false;
    const dirs: string[] = [];

    for (const arg of args) {
      if (arg === "-p") {
        recursive = true;
      } else if (!arg.startsWith("-")) {
        dirs.push(arg);
      }
    }

    if (dirs.length === 0) {
      this.error("mkdir: missing operand\n");
      return;
    }

    for (const dir of dirs) {
      this.fs.mkdir(dir, { recursive });
    }
  }

  private cmdTouch(args: string[]): void {
    if (args.length === 0) {
      this.error("touch: missing file operand\n");
      return;
    }

    for (const path of args) {
      this.fs.touch(path);
    }
  }

  private cmdRm(args: string[]): void {
    let recursive = false;
    let force = false;
    const files: string[] = [];

    for (const arg of args) {
      if (arg.startsWith("-")) {
        if (arg.includes("r") || arg.includes("R")) recursive = true;
        if (arg.includes("f")) force = true;
      } else {
        files.push(arg);
      }
    }

    if (files.length === 0) {
      this.error("rm: missing operand\n");
      return;
    }

    for (const file of files) {
      this.fs.rm(file, { recursive, force });
    }
  }

  private cmdRmdir(args: string[]): void {
    if (args.length === 0) {
      this.error("rmdir: missing operand\n");
      return;
    }

    for (const dir of args) {
      this.fs.rmdir(dir);
    }
  }

  private cmdCp(args: string[]): void {
    let recursive = false;
    const paths: string[] = [];

    for (const arg of args) {
      if (arg === "-r" || arg === "-R") {
        recursive = true;
      } else if (!arg.startsWith("-")) {
        paths.push(arg);
      }
    }

    if (paths.length < 2) {
      this.error("cp: missing destination file operand\n");
      return;
    }

    const dest = paths.pop()!;
    for (const src of paths) {
      this.fs.cp(src, dest, { recursive });
    }
  }

  private cmdMv(args: string[]): void {
    const paths = args.filter((a) => !a.startsWith("-"));

    if (paths.length < 2) {
      this.error("mv: missing destination file operand\n");
      return;
    }

    const dest = paths.pop()!;
    for (const src of paths) {
      this.fs.mv(src, dest);
    }
  }

  private cmdEcho(args: string[]): void {
    // Handle -n flag (no newline)
    let noNewline = false;
    let startIdx = 0;
    if (args[0] === "-n") {
      noNewline = true;
      startIdx = 1;
    }

    const text = args.slice(startIdx).join(" ");
    this.output(text + (noNewline ? "" : "\n"));
  }

  private cmdClear(): void {
    // Send clear screen escape sequence
    this.output("\x1b[2J\x1b[H");
  }

  private cmdHelp(): void {
    this.output(`${BOLD}Available Commands${RESET}

${CYAN}File Operations:${RESET}
  ls [-la] [path]     List directory contents
  cat <file>          Display file contents
  head [-n N] <file>  Display first N lines (default 10)
  tail [-n N] <file>  Display last N lines (default 10)
  wc <file>           Count lines, words, characters
  touch <file>        Create empty file or update timestamp
  cp [-r] <src> <dst> Copy files or directories
  mv <src> <dst>      Move/rename files or directories
  rm [-rf] <file>     Remove files or directories
  mkdir [-p] <dir>    Create directories

${CYAN}Navigation:${RESET}
  cd [dir]            Change directory (~ for home)
  pwd                 Print working directory

${CYAN}System:${RESET}
  echo [-n] <text>    Print text
  whoami              Print current user
  hostname            Print system hostname
  date                Print current date/time
  uname [-a]          Print system information
  env                 Print environment variables
  export VAR=value    Set environment variable
  clear               Clear the screen
  help                Show this help message

${CYAN}Network:${RESET}
  curl <url>          Fetch URL (supports ascii.live animations)

${CYAN}Coming Soon:${RESET}
  vim <file>          Edit file with vim

${DIM}Press Ctrl+C to cancel operations${RESET}
`);
  }

  private cmdUname(args: string[]): void {
    const showAll = args.includes("-a");
    if (showAll) {
      this.output("GhosttyWeb 1.0.0 wasm32 WebAssembly Browser\n");
    } else {
      this.output("GhosttyWeb\n");
    }
  }

  private cmdEnv(): void {
    for (const [key, value] of this.env) {
      this.output(`${key}=${value}\n`);
    }
  }

  private cmdExport(args: string[]): void {
    for (const arg of args) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx > 0) {
        const key = arg.slice(0, eqIdx);
        const value = arg.slice(eqIdx + 1);
        this.env.set(key, value);
      }
    }
  }

  private cmdHead(args: string[]): void {
    let lines = 10;
    const files: string[] = [];

    for (let i = 0; i < args.length; i++) {
      const arg = args[i]!;
      if (arg === "-n" && args[i + 1]) {
        lines = parseInt(args[++i]!, 10) || 10;
      } else if (!arg.startsWith("-")) {
        files.push(arg);
      }
    }

    if (files.length === 0) {
      this.error("head: missing file operand\n");
      return;
    }

    for (const file of files) {
      const content = this.fs.readTextFile(file);
      const fileLines = content.split("\n").slice(0, lines);
      this.output(fileLines.join("\n") + "\n");
    }
  }

  private cmdTail(args: string[]): void {
    let lines = 10;
    const files: string[] = [];

    for (let i = 0; i < args.length; i++) {
      const arg = args[i]!;
      if (arg === "-n" && args[i + 1]) {
        lines = parseInt(args[++i]!, 10) || 10;
      } else if (!arg.startsWith("-")) {
        files.push(arg);
      }
    }

    if (files.length === 0) {
      this.error("tail: missing file operand\n");
      return;
    }

    for (const file of files) {
      const content = this.fs.readTextFile(file);
      const allLines = content.split("\n");
      const fileLines = allLines.slice(-lines);
      this.output(fileLines.join("\n") + "\n");
    }
  }

  private cmdWc(args: string[]): void {
    const files = args.filter((a) => !a.startsWith("-"));

    if (files.length === 0) {
      this.error("wc: missing file operand\n");
      return;
    }

    let totalLines = 0;
    let totalWords = 0;
    let totalChars = 0;

    for (const file of files) {
      const content = this.fs.readTextFile(file);
      const lines = content.split("\n").length - 1;
      const words = content.split(/\s+/).filter((w) => w.length > 0).length;
      const chars = content.length;

      totalLines += lines;
      totalWords += words;
      totalChars += chars;

      this.output(
        `${lines.toString().padStart(8)} ${words.toString().padStart(8)} ${chars.toString().padStart(8)} ${file}\n`,
      );
    }

    if (files.length > 1) {
      this.output(
        `${totalLines.toString().padStart(8)} ${totalWords.toString().padStart(8)} ${totalChars.toString().padStart(8)} total\n`,
      );
    }
  }

  private async cmdCurl(args: string[]): Promise<void> {
    if (args.length === 0) {
      this.error("curl: missing URL\n");
      return;
    }

    let url: string = args[0]!;

    // Handle ascii.live shorthand
    if (url.startsWith("ascii.live/") || url === "ascii.live") {
      const animation = url.replace("ascii.live/", "") || "parrot";
      url = `/api/ascii/${animation}`;
    } else if (!url.startsWith("http://") && !url.startsWith("https://") && !url.startsWith("/")) {
      url = "https://" + url;
    }

    // Only allow internal API calls for security
    if (!url.startsWith("/api/")) {
      this.error("curl: only internal API calls are supported for security\n");
      this.output(`${DIM}Try: curl ascii.live/parrot${RESET}\n`);
      return;
    }

    this.streamAbortController = new AbortController();

    try {
      const response = await fetch(url, {
        signal: this.streamAbortController.signal,
      });

      if (!response.ok) {
        this.error(`curl: (${response.status}) ${response.statusText}\n`);
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        this.error("curl: no response body\n");
        return;
      }

      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const text = decoder.decode(value, { stream: true });
        this.output(text);
      }
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        this.output("\n^C\n");
      } else {
        this.error(`curl: ${e}\n`);
      }
    } finally {
      this.streamAbortController = null;
    }
  }

  private async cmdVim(args: string[]): Promise<void> {
    if (!this.onVimLaunch) {
      this.output(`${YELLOW}vim is not available in this session.${RESET}\n`);
      this.output(`${DIM}Use cat to view files instead.${RESET}\n`);
      return;
    }

    // Get the file path (if any)
    const filePath = args.filter((a) => !a.startsWith("-"))[0] || null;

    // Normalize the path if provided
    let normalizedPath: string | null = null;
    if (filePath) {
      normalizedPath = this.fs.normalizePath(filePath);

      // Check if file exists, if not we'll create it
      if (!this.fs.exists(normalizedPath)) {
        // Create parent directory if needed
        const dir = this.fs.dirname(normalizedPath);
        if (!this.fs.exists(dir)) {
          this.error(`vim: ${dir}: No such file or directory\n`);
          return;
        }
      }
    }

    try {
      await this.onVimLaunch(normalizedPath);
    } catch (e) {
      this.error(`vim: ${e}\n`);
    }
  }

  /**
   * Get the filesystem instance (for Vim integration)
   */
  getFS(): VirtualFS {
    return this.fs;
  }

  // ============ History ============

  /**
   * Get previous command from history
   */
  historyUp(): string | null {
    if (this.historyIndex > 0) {
      this.historyIndex--;
      return this.history[this.historyIndex] ?? null;
    }
    return null;
  }

  /**
   * Get next command from history
   */
  historyDown(): string | null {
    if (this.historyIndex < this.history.length - 1) {
      this.historyIndex++;
      return this.history[this.historyIndex] ?? null;
    }
    this.historyIndex = this.history.length;
    return "";
  }

  /**
   * Tab completion for paths
   */
  complete(partial: string): string[] {
    const parts = this.parseCommandLine(partial);
    if (parts.length === 0) {
      return [];
    }

    const lastPart = parts[parts.length - 1]!;
    const normalized = this.fs.normalizePath(lastPart);
    const dir = this.fs.dirname(normalized);
    const prefix = this.fs.basename(normalized);

    try {
      const entries = this.fs.readdir(dir);
      const matches = entries
        .filter((e) => e.name.startsWith(prefix))
        .map((e) => {
          const fullPath = dir === "/" ? `/${e.name}` : `${dir}/${e.name}`;
          return e.type === "directory" ? fullPath + "/" : fullPath;
        });
      return matches;
    } catch {
      return [];
    }
  }
}

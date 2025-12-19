/**
 * Virtual Filesystem - In-memory POSIX-like filesystem for the web terminal
 *
 * Supports:
 * - Files and directories
 * - Absolute and relative paths
 * - Basic permissions (read/write/execute)
 * - Timestamps (created, modified)
 */

export type FileType = "file" | "directory";

export interface FileStat {
  type: FileType;
  size: number;
  mode: number; // Unix-style permissions (e.g., 0o755)
  created: Date;
  modified: Date;
}

interface FileNode {
  type: "file";
  content: Uint8Array;
  mode: number;
  created: Date;
  modified: Date;
}

interface DirectoryNode {
  type: "directory";
  children: Map<string, FSNode>;
  mode: number;
  created: Date;
  modified: Date;
}

type FSNode = FileNode | DirectoryNode;

export interface DirEntry {
  name: string;
  type: FileType;
  size: number;
  mode: number;
  modified: Date;
}

export class VirtualFSError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "VirtualFSError";
  }
}

// Common error codes
export const ENOENT = "ENOENT"; // No such file or directory
export const EEXIST = "EEXIST"; // File exists
export const ENOTDIR = "ENOTDIR"; // Not a directory
export const EISDIR = "EISDIR"; // Is a directory
export const ENOTEMPTY = "ENOTEMPTY"; // Directory not empty
export const EACCES = "EACCES"; // Permission denied
export const EINVAL = "EINVAL"; // Invalid argument

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class VirtualFS {
  private root: DirectoryNode;
  private cwd: string = "/home/guest";

  constructor() {
    this.root = this.createDirectory();
  }

  private createDirectory(mode = 0o755): DirectoryNode {
    const now = new Date();
    return {
      type: "directory",
      children: new Map(),
      mode,
      created: now,
      modified: now,
    };
  }

  private createFile(content: Uint8Array = new Uint8Array(), mode = 0o644): FileNode {
    const now = new Date();
    return {
      type: "file",
      content,
      mode,
      created: now,
      modified: now,
    };
  }

  /**
   * Normalize a path - resolve . and .., handle trailing slashes
   */
  normalizePath(path: string): string {
    // Handle empty path
    if (!path || path === "") {
      return this.cwd;
    }

    // Handle relative paths
    let fullPath: string;
    if (path.startsWith("/")) {
      fullPath = path;
    } else if (path.startsWith("~")) {
      fullPath = "/home/guest" + path.slice(1);
    } else {
      fullPath = this.cwd + "/" + path;
    }

    // Split and process
    const parts = fullPath.split("/").filter((p) => p !== "" && p !== ".");
    const result: string[] = [];

    for (const part of parts) {
      if (part === "..") {
        result.pop();
      } else {
        result.push(part);
      }
    }

    return "/" + result.join("/");
  }

  /**
   * Split a path into parent directory and basename
   */
  private splitPath(path: string): { parent: string; name: string } {
    const normalized = this.normalizePath(path);
    const lastSlash = normalized.lastIndexOf("/");
    if (lastSlash === 0) {
      return { parent: "/", name: normalized.slice(1) };
    }
    return {
      parent: normalized.slice(0, lastSlash),
      name: normalized.slice(lastSlash + 1),
    };
  }

  /**
   * Navigate to a node by path
   */
  private getNode(path: string): FSNode | null {
    const normalized = this.normalizePath(path);
    if (normalized === "/") {
      return this.root;
    }

    const parts = normalized.split("/").filter((p) => p !== "");
    let current: FSNode = this.root;

    for (const part of parts) {
      if (current.type !== "directory") {
        return null;
      }
      const child = current.children.get(part);
      if (!child) {
        return null;
      }
      current = child;
    }

    return current;
  }

  /**
   * Get the parent directory node
   */
  private getParentNode(path: string): DirectoryNode | null {
    const { parent } = this.splitPath(path);
    const node = this.getNode(parent);
    if (!node || node.type !== "directory") {
      return null;
    }
    return node;
  }

  // ============ Public API ============

  /**
   * Get current working directory
   */
  getCwd(): string {
    return this.cwd;
  }

  /**
   * Change current working directory
   */
  chdir(path: string): void {
    const normalized = this.normalizePath(path);
    const node = this.getNode(normalized);

    if (!node) {
      throw new VirtualFSError(ENOENT, `cd: ${path}: No such file or directory`);
    }
    if (node.type !== "directory") {
      throw new VirtualFSError(ENOTDIR, `cd: ${path}: Not a directory`);
    }

    this.cwd = normalized;
  }

  /**
   * Check if a path exists
   */
  exists(path: string): boolean {
    return this.getNode(path) !== null;
  }

  /**
   * Get file/directory stats
   */
  stat(path: string): FileStat {
    const node = this.getNode(path);
    if (!node) {
      throw new VirtualFSError(ENOENT, `stat: ${path}: No such file or directory`);
    }

    return {
      type: node.type,
      size: node.type === "file" ? node.content.length : 0,
      mode: node.mode,
      created: node.created,
      modified: node.modified,
    };
  }

  /**
   * List directory contents
   */
  readdir(path: string): DirEntry[] {
    const node = this.getNode(path);
    if (!node) {
      throw new VirtualFSError(ENOENT, `ls: ${path}: No such file or directory`);
    }
    if (node.type !== "directory") {
      throw new VirtualFSError(ENOTDIR, `ls: ${path}: Not a directory`);
    }

    const entries: DirEntry[] = [];
    for (const [name, child] of node.children) {
      entries.push({
        name,
        type: child.type,
        size: child.type === "file" ? child.content.length : 0,
        mode: child.mode,
        modified: child.modified,
      });
    }

    // Sort: directories first, then alphabetically
    entries.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === "directory" ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });

    return entries;
  }

  /**
   * Create a directory (and parent directories if they don't exist)
   */
  mkdir(path: string, options: { recursive?: boolean } = {}): void {
    const normalized = this.normalizePath(path);

    if (this.exists(normalized)) {
      if (options.recursive) {
        // mkdir -p: don't error if exists
        const node = this.getNode(normalized);
        if (node?.type !== "directory") {
          throw new VirtualFSError(EEXIST, `mkdir: ${path}: File exists`);
        }
        return;
      }
      throw new VirtualFSError(EEXIST, `mkdir: ${path}: File exists`);
    }

    const { parent, name } = this.splitPath(normalized);

    if (options.recursive && !this.exists(parent)) {
      this.mkdir(parent, { recursive: true });
    }

    const parentNode = this.getParentNode(normalized);
    if (!parentNode) {
      throw new VirtualFSError(ENOENT, `mkdir: ${path}: No such file or directory`);
    }

    parentNode.children.set(name, this.createDirectory());
    parentNode.modified = new Date();
  }

  /**
   * Read file contents as Uint8Array
   */
  readFile(path: string): Uint8Array {
    const node = this.getNode(path);
    if (!node) {
      throw new VirtualFSError(ENOENT, `cat: ${path}: No such file or directory`);
    }
    if (node.type !== "file") {
      throw new VirtualFSError(EISDIR, `cat: ${path}: Is a directory`);
    }

    return node.content;
  }

  /**
   * Read file contents as string
   */
  readTextFile(path: string): string {
    return decoder.decode(this.readFile(path));
  }

  /**
   * Write file contents (creates file if doesn't exist)
   */
  writeFile(path: string, content: Uint8Array | string): void {
    const normalized = this.normalizePath(path);
    const { parent, name } = this.splitPath(normalized);

    const parentNode = this.getParentNode(normalized);
    if (!parentNode) {
      throw new VirtualFSError(ENOENT, `write: ${parent}: No such file or directory`);
    }

    const existingNode = parentNode.children.get(name);
    if (existingNode?.type === "directory") {
      throw new VirtualFSError(EISDIR, `write: ${path}: Is a directory`);
    }

    const data = typeof content === "string" ? encoder.encode(content) : content;

    if (existingNode) {
      // Update existing file
      existingNode.content = data;
      existingNode.modified = new Date();
    } else {
      // Create new file
      parentNode.children.set(name, this.createFile(data));
      parentNode.modified = new Date();
    }
  }

  /**
   * Append to file contents
   */
  appendFile(path: string, content: Uint8Array | string): void {
    const data = typeof content === "string" ? encoder.encode(content) : content;

    try {
      const existing = this.readFile(path);
      const combined = new Uint8Array(existing.length + data.length);
      combined.set(existing);
      combined.set(data, existing.length);
      this.writeFile(path, combined);
    } catch (e) {
      if (e instanceof VirtualFSError && e.code === ENOENT) {
        this.writeFile(path, data);
      } else {
        throw e;
      }
    }
  }

  /**
   * Create an empty file or update timestamp (like touch)
   */
  touch(path: string): void {
    const normalized = this.normalizePath(path);
    const node = this.getNode(normalized);

    if (node) {
      node.modified = new Date();
    } else {
      this.writeFile(normalized, "");
    }
  }

  /**
   * Remove a file
   */
  unlink(path: string): void {
    const normalized = this.normalizePath(path);
    const { name } = this.splitPath(normalized);

    const parentNode = this.getParentNode(normalized);
    if (!parentNode) {
      throw new VirtualFSError(ENOENT, `rm: ${path}: No such file or directory`);
    }

    const node = parentNode.children.get(name);
    if (!node) {
      throw new VirtualFSError(ENOENT, `rm: ${path}: No such file or directory`);
    }
    if (node.type === "directory") {
      throw new VirtualFSError(EISDIR, `rm: ${path}: Is a directory`);
    }

    parentNode.children.delete(name);
    parentNode.modified = new Date();
  }

  /**
   * Remove a directory
   */
  rmdir(path: string, options: { recursive?: boolean } = {}): void {
    const normalized = this.normalizePath(path);

    if (normalized === "/") {
      throw new VirtualFSError(EINVAL, `rmdir: cannot remove root directory`);
    }

    const { name } = this.splitPath(normalized);

    const parentNode = this.getParentNode(normalized);
    if (!parentNode) {
      throw new VirtualFSError(ENOENT, `rmdir: ${path}: No such file or directory`);
    }

    const node = parentNode.children.get(name);
    if (!node) {
      throw new VirtualFSError(ENOENT, `rmdir: ${path}: No such file or directory`);
    }
    if (node.type !== "directory") {
      throw new VirtualFSError(ENOTDIR, `rmdir: ${path}: Not a directory`);
    }

    if (node.children.size > 0) {
      if (options.recursive) {
        // Recursively delete contents
        for (const [childName] of node.children) {
          const childPath = normalized + "/" + childName;
          const childNode = node.children.get(childName)!;
          if (childNode.type === "directory") {
            this.rmdir(childPath, { recursive: true });
          } else {
            this.unlink(childPath);
          }
        }
      } else {
        throw new VirtualFSError(ENOTEMPTY, `rmdir: ${path}: Directory not empty`);
      }
    }

    parentNode.children.delete(name);
    parentNode.modified = new Date();
  }

  /**
   * Remove a file or directory (convenience method for rm)
   */
  rm(path: string, options: { recursive?: boolean; force?: boolean } = {}): void {
    const normalized = this.normalizePath(path);

    try {
      const stat = this.stat(normalized);
      if (stat.type === "directory") {
        this.rmdir(normalized, options);
      } else {
        this.unlink(normalized);
      }
    } catch (e) {
      if (e instanceof VirtualFSError && e.code === ENOENT && options.force) {
        // -f flag: don't error on missing files
        return;
      }
      throw e;
    }
  }

  /**
   * Copy a file
   */
  cp(src: string, dest: string, options: { recursive?: boolean } = {}): void {
    const srcNode = this.getNode(src);
    if (!srcNode) {
      throw new VirtualFSError(ENOENT, `cp: ${src}: No such file or directory`);
    }

    const destNormalized = this.normalizePath(dest);
    const destNode = this.getNode(destNormalized);

    // If dest is a directory, copy into it
    let finalDest = destNormalized;
    if (destNode?.type === "directory") {
      const { name } = this.splitPath(src);
      finalDest = destNormalized + "/" + name;
    }

    if (srcNode.type === "file") {
      this.writeFile(finalDest, srcNode.content.slice());
    } else {
      if (!options.recursive) {
        throw new VirtualFSError(EISDIR, `cp: ${src}: Is a directory (use -r to copy)`);
      }
      // Copy directory recursively
      this.mkdir(finalDest, { recursive: true });
      for (const [childName] of srcNode.children) {
        this.cp(src + "/" + childName, finalDest + "/" + childName, options);
      }
    }
  }

  /**
   * Move/rename a file or directory
   */
  mv(src: string, dest: string): void {
    const srcNode = this.getNode(src);
    if (!srcNode) {
      throw new VirtualFSError(ENOENT, `mv: ${src}: No such file or directory`);
    }

    const srcNormalized = this.normalizePath(src);
    const destNormalized = this.normalizePath(dest);
    const { parent: srcParent, name: srcName } = this.splitPath(srcNormalized);
    const destNode = this.getNode(destNormalized);

    let destParent: string;
    let destName: string;

    if (destNode?.type === "directory") {
      // Move into directory
      destParent = destNormalized;
      destName = srcName;
    } else {
      const split = this.splitPath(destNormalized);
      destParent = split.parent;
      destName = split.name;
    }

    const srcParentNode = this.getNode(srcParent) as DirectoryNode;
    const destParentNode = this.getNode(destParent) as DirectoryNode;

    if (!destParentNode) {
      throw new VirtualFSError(ENOENT, `mv: ${destParent}: No such file or directory`);
    }

    // Check if destination exists
    const existingDest = destParentNode.children.get(destName);
    if (existingDest) {
      if (existingDest.type === "directory" && srcNode.type === "file") {
        throw new VirtualFSError(EISDIR, `mv: cannot overwrite directory with file`);
      }
      if (existingDest.type === "file" && srcNode.type === "directory") {
        throw new VirtualFSError(ENOTDIR, `mv: cannot overwrite file with directory`);
      }
    }

    // Perform the move
    srcParentNode.children.delete(srcName);
    srcParentNode.modified = new Date();
    destParentNode.children.set(destName, srcNode);
    destParentNode.modified = new Date();
  }

  /**
   * Get the basename of a path
   */
  basename(path: string): string {
    const normalized = this.normalizePath(path);
    const { name } = this.splitPath(normalized);
    return name || "/";
  }

  /**
   * Get the directory name of a path
   */
  dirname(path: string): string {
    const normalized = this.normalizePath(path);
    const { parent } = this.splitPath(normalized);
    return parent;
  }
}

// Singleton instance
let instance: VirtualFS | null = null;

export function getFS(): VirtualFS {
  if (!instance) {
    instance = new VirtualFS();
  }
  return instance;
}

export function resetFS(): void {
  instance = null;
}

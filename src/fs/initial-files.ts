/**
 * Initial filesystem contents for the virtual terminal
 */

import { VirtualFS } from "./virtualfs";

export function populateInitialFiles(fs: VirtualFS): void {
  // Create directory structure
  fs.mkdir("/bin", { recursive: true });
  fs.mkdir("/home/guest/projects", { recursive: true });
  fs.mkdir("/home/guest/documents", { recursive: true });
  fs.mkdir("/tmp", { recursive: true });
  fs.mkdir("/etc", { recursive: true });

  // Create welcome file
  fs.writeFile(
    "/home/guest/welcome.txt",
    `Welcome to the Ghostty Web Terminal!
=====================================

This is a demonstration of libghostty-vt running in the browser.
The terminal uses WebGPU for rendering and WebAssembly for parsing.

Try some commands:
  ls          - list files
  cat <file>  - view file contents
  cd <dir>    - change directory
  pwd         - print working directory
  mkdir <dir> - create directory
  touch <file>- create empty file
  echo <text> - print text
  vim <file>  - edit file (coming soon!)
  clear       - clear the screen
  help        - show available commands

Enjoy exploring!
`,
  );

  // Create a sample project
  fs.writeFile(
    "/home/guest/projects/hello.js",
    `// A simple JavaScript program
function greet(name) {
  return \`Hello, \${name}!\`;
}

console.log(greet("World"));
console.log(greet("Ghostty"));
`,
  );

  fs.writeFile(
    "/home/guest/projects/fibonacci.py",
    `#!/usr/bin/env python3
"""Calculate Fibonacci numbers"""

def fibonacci(n: int) -> int:
    """Return the nth Fibonacci number."""
    if n <= 1:
        return n
    return fibonacci(n - 1) + fibonacci(n - 2)

def main():
    print("Fibonacci sequence:")
    for i in range(10):
        print(f"  F({i}) = {fibonacci(i)}")

if __name__ == "__main__":
    main()
`,
  );

  fs.writeFile(
    "/home/guest/projects/README.md",
    `# Sample Projects

This directory contains sample code files for testing the terminal.

## Files

- \`hello.js\` - A simple JavaScript greeting program
- \`fibonacci.py\` - Python script to calculate Fibonacci numbers

## Usage

View any file with:
\`\`\`
cat <filename>
\`\`\`

Edit with vim (coming soon):
\`\`\`
vim <filename>
\`\`\`
`,
  );

  // Create some documents
  fs.writeFile(
    "/home/guest/documents/notes.txt",
    `My Notes
========

TODO:
- [x] Set up terminal emulator
- [x] Add virtual filesystem
- [ ] Integrate vim
- [ ] Add clipboard support

Ideas:
- Could add more shell commands
- Maybe add syntax highlighting for cat
- Consider adding a simple text editor as fallback
`,
  );

  fs.writeFile(
    "/home/guest/documents/quotes.txt",
    `Famous Programming Quotes
=========================

"Any fool can write code that a computer can understand.
Good programmers write code that humans can understand."
  - Martin Fowler

"First, solve the problem. Then, write the code."
  - John Johnson

"The most dangerous phrase in the language is,
'We've always done it this way.'"
  - Grace Hopper

"Simplicity is the soul of efficiency."
  - Austin Freeman
`,
  );

  // Create a .profile (hidden file)
  fs.writeFile(
    "/home/guest/.profile",
    `# User profile
# This file is executed on login

export EDITOR=vim
export PAGER=less
export PS1="guest@ghostty:$ "
`,
  );

  // Create /etc files
  fs.writeFile(
    "/etc/hostname",
    `ghostty-web
`,
  );

  fs.writeFile(
    "/etc/motd",
    `
  ▄████  ██░ ██  ▒█████    ██████ ▄▄▄█████▓▄▄▄█████▓▓██   ██▓
 ██▒ ▀█▒▓██░ ██▒▒██▒  ██▒▒██    ▒ ▓  ██▒ ▓▒▓  ██▒ ▓▒ ▒██  ██▒
▒██░▄▄▄░▒██▀▀██░▒██░  ██▒░ ▓██▄   ▒ ▓██░ ▒░▒ ▓██░ ▒░  ▒██ ██░
░▓█  ██▓░▓█ ░██ ▒██   ██░  ▒   ██▒░ ▓██▓ ░ ░ ▓██▓ ░   ░ ▐██▓░
░▒▓███▀▒░▓█▒░██▓░ ████▓▒░▒██████▒▒  ▒██▒ ░   ▒██▒ ░   ░ ██▒▓░
 ░▒   ▒  ▒ ░░▒░▒░ ▒░▒░▒░ ▒ ▒▓▒ ▒ ░  ▒ ░░     ▒ ░░      ██▒▒▒ 
  ░   ░  ▒ ░▒░ ░  ░ ▒ ▒░ ░ ░▒  ░ ░    ░        ░     ▓██ ░▒░ 
░ ░   ░  ░  ░░ ░░ ░ ░ ▒  ░  ░  ░    ░        ░       ▒ ▒ ░░  
      ░  ░  ░  ░    ░ ░        ░                     ░ ░     
                                                     ░ ░     
         Web Terminal powered by libghostty-vt

`,
  );

  // Create a simple script in /bin
  fs.writeFile(
    "/bin/hello",
    `#!/bin/sh
echo "Hello from the virtual filesystem!"
`,
  );
}

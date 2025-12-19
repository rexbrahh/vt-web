# libghostty-vt Web Demo

A proof-of-concept web-based terminal emulator powered by [Ghostty's](https://github.com/ghostty-org/ghostty) VT parser (libghostty-vt) compiled to WebAssembly, with a WebGPU-based renderer.

## What is this?

This project demonstrates that a high-quality terminal emulator can run entirely in the browser:

- **libghostty-vt**: Ghostty's terminal emulation core, handling VT/ANSI escape sequence parsing
- **WebGPU Renderer**: Hardware-accelerated terminal rendering using instanced drawing
- **Client-side only**: No backend needed - everything runs in your browser

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Browser                                  │
├─────────────────────────────────────────────────────────────────┤
│  ┌──────────────┐     ┌──────────────────────────────────────┐  │
│  │ Demo Content │────▶│     libghostty-vt (WASM ~413KB)      │  │
│  │  - Parrot    │     │  - VT/ANSI sequence parsing          │  │
│  │  - Matrix    │     │  - Terminal state management         │  │
│  └──────────────┘     │  - Cell rendering data               │  │
│                       └─────────────────┬────────────────────┘  │
│                                         │                       │
│                       ┌─────────────────▼────────────────────┐  │
│                       │     WebGPU Renderer                  │  │
│                       │  - Glyph atlas                       │  │
│                       │  - Instanced quad rendering          │  │
│                       │  - 60 FPS hardware acceleration      │  │
│                       └─────────────────┬────────────────────┘  │
│                                         ▼                       │
│                       ┌──────────────────────────────────────┐  │
│                       │           <canvas>                   │  │
│                       └──────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

## Requirements

- **Bun** v1.0+ (for development)
- **Zig** v0.15.2+ (for building WASM module)
- **Browser with WebGPU support**: Chrome 113+, Edge 113+, or Firefox Nightly

## Quick Start

```bash
# Install dependencies
bun install

# Start dev server
bun run dev

# Open http://localhost:3000
```

## Building the WASM Module

The WASM module is pre-built in `wasm/ghostty-vt.wasm`. To rebuild:

```bash
# Clone Ghostty at the correct commit
cd ghostty
git checkout 5714ed07a1012573261b7b7e3ed2add9c1504496

# Apply the WASM API patch
git apply ../ghostty-wasm-api.patch

# Build WASM
zig build lib-vt -Dtarget=wasm32-freestanding -Doptimize=ReleaseSmall

# Copy output
cp zig-out/bin/ghostty-vt.wasm ../wasm/
```

## Project Structure

```
vt-web/
├── index.ts              # Main entry point
├── server.ts             # Bun dev server
├── public/
│   └── index.html        # Demo page
├── src/
│   ├── ghostty.ts        # WASM bindings for libghostty-vt
│   ├── renderer/
│   │   ├── atlas.ts      # Glyph atlas for GPU rendering
│   │   └── webgpu.ts     # WebGPU terminal renderer
│   ├── animation/
│   │   └── driver.ts     # Frame & asciicast animation
│   └── demos/
│       ├── parrot.ts     # Party parrot animation
│       └── matrix.ts     # Matrix rain effect
├── wasm/
│   └── ghostty-vt.wasm   # Compiled VT library (~413KB)
└── ghostty/              # Ghostty submodule (for rebuilding)
```

## How It Works

1. **libghostty-vt WASM**: The core of Ghostty's terminal emulator, compiled to WebAssembly. This handles all the complex VT100/ANSI escape sequence parsing and terminal state management.

2. **TypeScript Bindings** (`src/ghostty.ts`): Thin wrapper around the WASM exports, providing a clean API for creating terminals, writing data, and reading cell state.

3. **WebGPU Renderer** (`src/renderer/webgpu.ts`): 
   - Creates a glyph atlas texture from 2D canvas rendering
   - Uses instanced rendering to draw all terminal cells in a single draw call
   - Each cell is a textured quad with foreground/background colors

4. **Animation System** (`src/animation/driver.ts`):
   - Frame-based animation for simple ASCII art sequences
   - Asciicast player for replaying recorded terminal sessions

## Demo Content

- **Party Parrot**: Classic ASCII art animation with ANSI colors
- **Matrix Rain**: Procedurally generated "digital rain" effect

## Future Ideas

- Stream content from ascii.live
- Keyboard input support
- WebSocket connection to real terminal sessions
- More demo content (neofetch, htop simulations, etc.)

## Credits

- [Ghostty](https://github.com/ghostty-org/ghostty) by Mitchell Hashimoto
- [ghostty-web](https://github.com/coder/ghostty-web) by Coder (inspiration for WASM approach)

## License

MIT
# vt-web

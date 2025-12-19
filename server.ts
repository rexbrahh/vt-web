/**
 * Server for the libghostty-vt Web Demo
 *
 * Includes COOP/COEP headers for SharedArrayBuffer support (required for Vim WASM)
 */

// Security headers required for SharedArrayBuffer (used by Vim WASM threading)
const securityHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// Helper to add security headers to response
function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(securityHeaders)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const server = Bun.serve({
  port: process.env.PORT ? parseInt(process.env.PORT) : 3000,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;

    // Serve index.html with security headers
    if (path === "/" || path === "/index.html") {
      const file = Bun.file("./public/index.html");
      return withSecurityHeaders(
        new Response(file, {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
      );
    }

    // Serve WASM files
    if (path.startsWith("/wasm/") && path.endsWith(".wasm")) {
      const file = Bun.file("." + path);
      if (await file.exists()) {
        return withSecurityHeaders(
          new Response(file, {
            headers: { "Content-Type": "application/wasm" },
          }),
        );
      }
    }

    // Serve Vim runtime data
    if (path.startsWith("/wasm/") && path.endsWith(".data")) {
      const file = Bun.file("." + path);
      if (await file.exists()) {
        return withSecurityHeaders(
          new Response(file, {
            headers: { "Content-Type": "application/octet-stream" },
          }),
        );
      }
    }

    // Serve Vim JS runtime
    if (path.startsWith("/wasm/") && path.endsWith(".js")) {
      const file = Bun.file("." + path);
      if (await file.exists()) {
        return withSecurityHeaders(
          new Response(file, {
            headers: { "Content-Type": "application/javascript" },
          }),
        );
      }
    }

    // Return empty favicon
    if (path === "/favicon.ico") {
      return new Response(null, { status: 204 });
    }

    // Proxy ascii.live requests (both /api/ascii/ and /ascii.live/ for compatibility)
    if (path.startsWith("/api/ascii/") || path.startsWith("/ascii.live/")) {
      const asciiPath = path.replace("/api/ascii/", "").replace("/ascii.live/", "");
      try {
        const response = await fetch(`https://ascii.live/${asciiPath}`, {
          headers: {
            "User-Agent": "curl/7.64.1",
          },
        });

        // Stream the response with security headers
        return new Response(response.body, {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Transfer-Encoding": "chunked",
            "Access-Control-Allow-Origin": "*",
            ...securityHeaders,
          },
        });
      } catch (err) {
        return new Response(`Failed to fetch: ${err}`, { status: 500 });
      }
    }

    // Serve TypeScript files - transpile and bundle on the fly
    if (path.endsWith(".ts")) {
      const filePath = path.startsWith("/") ? "." + path : path;
      try {
        // Use Bun's bundler to transpile TypeScript
        const result = await Bun.build({
          entrypoints: [filePath],
          minify: process.env.NODE_ENV === "production",
        });

        if (result.success && result.outputs.length > 0) {
          const output = result.outputs[0];
          return withSecurityHeaders(
            new Response(output, {
              headers: { "Content-Type": "application/javascript" },
            }),
          );
        } else {
          console.error("Build failed:", result.logs);
          return new Response("Build failed", { status: 500 });
        }
      } catch (err) {
        console.error("Transpile error:", err);
        return new Response(`Transpile error: ${err}`, { status: 500 });
      }
    }

    // 404
    return new Response("Not Found", { status: 404 });
  },
  // Disable development error overlay to prevent it from showing
  // ExitStatus errors (which are expected when Vim exits)
  development: false,
});

console.log(`Server running at http://localhost:${server.port}`);
console.log("SharedArrayBuffer enabled via COOP/COEP headers");

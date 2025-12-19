/**
 * Server for the libghostty-vt Web Demo
 *
 * Security features:
 * - COOP/COEP headers for SharedArrayBuffer support
 * - Rate limiting on proxy and dynamic endpoints
 * - Path validation to prevent traversal attacks
 * - Pre-built TypeScript bundle caching
 * - Content Security Policy
 * - Request logging
 */

// =============================================================================
// Configuration
// =============================================================================

const config = {
  port: process.env.PORT ? parseInt(process.env.PORT) : 3000,
  isProduction: process.env.NODE_ENV === "production",

  // Rate limiting settings
  rateLimit: {
    // Proxy endpoint: 10 requests per minute per IP
    proxy: { windowMs: 60_000, maxRequests: 10 },
    // TypeScript bundling: 30 requests per minute per IP
    bundle: { windowMs: 60_000, maxRequests: 30 },
    // General requests: 100 requests per minute per IP
    general: { windowMs: 60_000, maxRequests: 100 },
  },

  // Allowed paths for static files (whitelist)
  allowedStaticPaths: new Set([
    "/index.ts",
    "/wasm/ghostty-vt.wasm",
    "/wasm/vim-core.wasm",
    "/wasm/vim-core.js",
    "/wasm/vim-core.data",
    "/wasm/ncurses.fs.js",
    "/wasm/ncurses.fs.data",
  ]),

  // Allowed proxy targets (whitelist)
  allowedProxyTargets: ["parrot", "nyan", "rick", "forrest", "earth"],
};

// =============================================================================
// Security Headers
// =============================================================================

const securityHeaders = {
  // Required for SharedArrayBuffer (Vim WASM threading)
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",

  // Content Security Policy
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'", // Allow WASM execution
    "style-src 'self' 'unsafe-inline'", // Allow inline styles
    "img-src 'self' data:", // Allow data URIs for images
    "connect-src 'self'", // Only allow same-origin fetches
    "frame-ancestors 'none'", // Prevent clickjacking
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; "),

  // Additional security headers
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

// =============================================================================
// Rate Limiting
// =============================================================================

interface RateLimitEntry {
  count: number;
  resetTime: number;
}

class RateLimiter {
  private limits = new Map<string, RateLimitEntry>();
  private windowMs: number;
  private maxRequests: number;

  constructor(windowMs: number, maxRequests: number) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;

    // Clean up old entries every minute
    setInterval(() => this.cleanup(), 60_000);
  }

  isAllowed(key: string): boolean {
    const now = Date.now();
    const entry = this.limits.get(key);

    if (!entry || now > entry.resetTime) {
      this.limits.set(key, { count: 1, resetTime: now + this.windowMs });
      return true;
    }

    if (entry.count >= this.maxRequests) {
      return false;
    }

    entry.count++;
    return true;
  }

  private cleanup() {
    const now = Date.now();
    for (const [key, entry] of this.limits) {
      if (now > entry.resetTime) {
        this.limits.delete(key);
      }
    }
  }
}

// Create rate limiters
const proxyLimiter = new RateLimiter(
  config.rateLimit.proxy.windowMs,
  config.rateLimit.proxy.maxRequests,
);
const bundleLimiter = new RateLimiter(
  config.rateLimit.bundle.windowMs,
  config.rateLimit.bundle.maxRequests,
);
const generalLimiter = new RateLimiter(
  config.rateLimit.general.windowMs,
  config.rateLimit.general.maxRequests,
);

// =============================================================================
// TypeScript Bundle Cache
// =============================================================================

let bundleCache: { content: Uint8Array; etag: string } | null = null;

async function getBundledTypeScript(): Promise<{
  content: Uint8Array;
  etag: string;
}> {
  if (bundleCache) {
    return bundleCache;
  }

  console.log("[Build] Bundling TypeScript...");
  const startTime = Date.now();

  const result = await Bun.build({
    entrypoints: ["./index.ts"],
    minify: config.isProduction,
  });

  if (!result.success || result.outputs.length === 0) {
    console.error("[Build] Failed:", result.logs);
    throw new Error("TypeScript build failed");
  }

  const output = result.outputs[0];
  if (!output) {
    throw new Error("No build output");
  }

  const content = await output.arrayBuffer();
  const contentArray = new Uint8Array(content);

  // Generate ETag from content hash
  const hash = Bun.hash(contentArray);
  const etag = `"${hash.toString(16)}"`;

  bundleCache = { content: contentArray, etag };

  console.log(`[Build] Complete in ${Date.now() - startTime}ms`);
  return bundleCache;
}

// Pre-build on startup
getBundledTypeScript().catch((err) => {
  console.error("[Build] Startup build failed:", err);
});

// =============================================================================
// Path Validation
// =============================================================================

function isValidPath(path: string): boolean {
  // Reject paths with traversal attempts
  if (path.includes("..") || path.includes("//") || path.includes("\\")) {
    return false;
  }

  // Reject paths with null bytes or other control characters
  if (/[\x00-\x1f\x7f]/.test(path)) {
    return false;
  }

  return true;
}

function isAllowedStaticPath(path: string): boolean {
  return config.allowedStaticPaths.has(path);
}

// =============================================================================
// Request Logging
// =============================================================================

function logRequest(
  req: Request,
  status: number,
  ip: string,
  extra?: string,
): void {
  const timestamp = new Date().toISOString();
  const method = req.method;
  const path = new URL(req.url).pathname;
  const extraStr = extra ? ` [${extra}]` : "";

  console.log(`[${timestamp}] ${ip} ${method} ${path} ${status}${extraStr}`);
}

// =============================================================================
// Response Helpers
// =============================================================================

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

function rateLimitedResponse(): Response {
  return new Response("Too Many Requests", {
    status: 429,
    headers: {
      "Retry-After": "60",
      "Content-Type": "text/plain",
    },
  });
}

function getClientIP(req: Request): string {
  // Check common proxy headers
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const firstIP = forwarded.split(",")[0];
    return firstIP ? firstIP.trim() : "unknown";
  }

  const realIP = req.headers.get("x-real-ip");
  if (realIP) {
    return realIP;
  }

  // Fallback to a generic identifier
  return "unknown";
}

// =============================================================================
// Server
// =============================================================================

const server = Bun.serve({
  port: config.port,

  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;
    const ip = getClientIP(req);

    // Validate path
    if (!isValidPath(path)) {
      logRequest(req, 400, ip, "invalid path");
      return new Response("Bad Request", { status: 400 });
    }

    // General rate limiting
    if (!generalLimiter.isAllowed(ip)) {
      logRequest(req, 429, ip, "rate limited");
      return rateLimitedResponse();
    }

    // =========================================================================
    // Routes
    // =========================================================================

    // Serve index.html
    if (path === "/" || path === "/index.html") {
      const file = Bun.file("./public/index.html");
      logRequest(req, 200, ip);
      return withSecurityHeaders(
        new Response(file, {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
      );
    }

    // Serve bundled TypeScript
    if (path === "/index.ts") {
      // Additional rate limiting for bundle requests
      if (!bundleLimiter.isAllowed(ip)) {
        logRequest(req, 429, ip, "bundle rate limited");
        return rateLimitedResponse();
      }

      try {
        const { content, etag } = await getBundledTypeScript();

        // Check If-None-Match for caching
        const ifNoneMatch = req.headers.get("if-none-match");
        if (ifNoneMatch === etag) {
          logRequest(req, 304, ip, "cached");
          return new Response(null, { status: 304 });
        }

        logRequest(req, 200, ip);
        return withSecurityHeaders(
          new Response(content.buffer as ArrayBuffer, {
            headers: {
              "Content-Type": "application/javascript",
              ETag: etag,
              "Cache-Control": "public, max-age=3600", // Cache for 1 hour
            },
          }),
        );
      } catch (err) {
        console.error("[Bundle] Error:", err);
        logRequest(req, 500, ip, "bundle error");
        return new Response("Internal Server Error", { status: 500 });
      }
    }

    // Serve WASM and static files (whitelist only)
    if (path.startsWith("/wasm/")) {
      if (!isAllowedStaticPath(path)) {
        logRequest(req, 404, ip, "not in whitelist");
        return new Response("Not Found", { status: 404 });
      }

      const file = Bun.file("." + path);
      if (!(await file.exists())) {
        logRequest(req, 404, ip);
        return new Response("Not Found", { status: 404 });
      }

      // Determine content type
      let contentType = "application/octet-stream";
      if (path.endsWith(".wasm")) contentType = "application/wasm";
      else if (path.endsWith(".js")) contentType = "application/javascript";

      logRequest(req, 200, ip);
      return withSecurityHeaders(
        new Response(file, {
          headers: {
            "Content-Type": contentType,
            "Cache-Control": "public, max-age=86400", // Cache for 1 day
          },
        }),
      );
    }

    // Return empty favicon
    if (path === "/favicon.ico") {
      return new Response(null, { status: 204 });
    }

    // Proxy ascii.live requests (rate limited and whitelisted)
    if (path.startsWith("/api/ascii/") || path.startsWith("/ascii.live/")) {
      // Stricter rate limiting for proxy
      if (!proxyLimiter.isAllowed(ip)) {
        logRequest(req, 429, ip, "proxy rate limited");
        return rateLimitedResponse();
      }

      const asciiPath = path.replace("/api/ascii/", "").replace("/ascii.live/", "") || "";

      // Validate proxy target (whitelist)
      if (!asciiPath || !config.allowedProxyTargets.includes(asciiPath)) {
        logRequest(req, 403, ip, `proxy target not allowed: ${asciiPath}`);
        return new Response("Forbidden: Invalid animation target", {
          status: 403,
        });
      }

      try {
        // Add timeout for proxy requests
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10_000); // 10s timeout

        const response = await fetch(`https://ascii.live/${asciiPath}`, {
          headers: { "User-Agent": "curl/7.64.1" },
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        logRequest(req, 200, ip, `proxy: ${asciiPath}`);
        return new Response(response.body, {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Transfer-Encoding": "chunked",
            ...securityHeaders,
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[Proxy] Error for ${asciiPath}:`, message);
        logRequest(req, 502, ip, `proxy error: ${message}`);
        return new Response("Bad Gateway", { status: 502 });
      }
    }

    // 404 for everything else
    logRequest(req, 404, ip);
    return new Response("Not Found", { status: 404 });
  },

  // Disable development error overlay
  development: false,
});

console.log(`Server running at http://localhost:${server.port}`);
console.log(`Environment: ${config.isProduction ? "production" : "development"}`);
console.log("Security features enabled:");
console.log("  - COOP/COEP headers for SharedArrayBuffer");
console.log("  - Content Security Policy");
console.log("  - Rate limiting (proxy: 10/min, bundle: 30/min, general: 100/min)");
console.log("  - Path validation and whitelisting");
console.log("  - Request logging");

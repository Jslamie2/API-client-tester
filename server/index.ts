import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { extname, join, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { handleApi } from "./routes.ts";
import "./sqlite.ts";

const root = join(import.meta.dirname, "..");
const dev = process.argv.includes("--dev");
// Values already set win, so .env.local takes priority over .env.
for (const name of [".env.local", ".env"]) {
  const file = join(root, name);
  if (existsSync(file)) process.loadEnvFile(file);
}

async function api(url: URL, req: IncomingMessage, res: ServerResponse) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers))
    if (value !== undefined)
      headers.set(key, Array.isArray(value) ? value.join(", ") : value);
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const init: RequestInit & { duplex: "half" } = {
    method: req.method,
    headers,
    body: hasBody ? (Readable.toWeb(req) as ReadableStream) : undefined,
    duplex: "half",
  };
  const response = await handleApi(new Request(url, init));
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) {
    res.end();
    return;
  }
  // Stream the reply. Either side may close early, for example a live stream.
  await pipeline(
    Readable.fromWeb(response.body as import("node:stream/web").ReadableStream),
    res,
  ).catch(() => res.destroy());
}

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpeg": "image/jpeg",
  ".webmanifest": "application/manifest+json",
};
// Only files listed at startup can be served, so no path can reach outside dist.
function builtFiles() {
  const dist = join(root, "dist");
  if (!existsSync(join(dist, "index.html"))) {
    console.error("Run npm run build before npm start.");
    process.exit(1);
  }
  const files = new Map<string, string>();
  for (const name of readdirSync(dist, { recursive: true, encoding: "utf8" })) {
    const file = join(dist, name);
    if (statSync(file).isFile())
      files.set("/" + name.split(sep).join("/"), file);
  }
  for (const page of ["/", "/tester", "/tester/"])
    files.set(page, join(dist, "index.html"));
  return (path: string, res: ServerResponse) => {
    const file = files.get(path);
    if (!file) {
      res.writeHead(404).end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": types[extname(file)] ?? "application/octet-stream",
      "Cache-Control": path.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    });
    res.end(readFileSync(file));
  };
}

const server = createServer(async (req, res) => {
  try {
    const target = "http://" + (req.headers.host ?? "localhost") + req.url;
    if (!URL.canParse(target)) {
      res.writeHead(400).end();
      return;
    }
    const url = new URL(target);
    if (url.pathname.startsWith("/api/")) await api(url, req, res);
    else if (req.method !== "GET" && req.method !== "HEAD")
      res.writeHead(405).end();
    else page(url.pathname, res, req);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

let page: (path: string, res: ServerResponse, req: IncomingMessage) => void;
if (dev) {
  const { createServer: createVite } = await import("vite");
  const vite = await createVite({
    root,
    server: { middlewareMode: true, ws: { server } },
  });
  page = (_, res, req) => vite.middlewares(req, res);
} else page = builtFiles();

// Browsers keep the workspace key per address, so the port must stay the same.
const wanted = Number(process.env.PORT) || 3000;
let port = wanted;
server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE" && !process.env.PORT && port < wanted + 10)
    server.listen(++port);
  else {
    console.error(error.message);
    process.exit(1);
  }
});
server.on("listening", () => {
  if (port !== wanted) console.log(`Port ${wanted} is in use.`);
  console.log(`DashWisely API Tester: http://localhost:${port}`);
});
server.listen(port);

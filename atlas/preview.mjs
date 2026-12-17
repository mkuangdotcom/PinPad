import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { readLocalNotices } from "./lib/local-notices.mjs";
import { resolve, extname, sep } from "node:path";
import { resolvePin } from "./worker.mjs";

const port = Number(process.env.PINPAD_ATLAS_PORT || (process.argv.includes("--free-port") ? 0 : 4181));
const root = resolve(import.meta.dirname, "out");
const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".pbf": "application/x-protobuf",
  ".txt": "text/plain",
  ".md": "text/plain",
};
let devHandler;
if (process.argv.includes("--dev")) {
  const next = (await import("next")).default;
  const app = next({
    dev: true,
    dir: import.meta.dirname,
    hostname: "127.0.0.1",
    port,
  });
  await app.prepare();
  devHandler = app.getRequestHandler();
} else {
  await stat(resolve(root, "index.html")).catch(() => {
    throw Error("Run npm run atlas:build first.");
  });
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1:" + port);
    if (url.pathname === "/local-rentals.json") {
      res.setHeader("Cache-Control", "no-store");
      if (!["GET", "HEAD"].includes(req.method)) {
        res.writeHead(405, { Allow: "GET, HEAD" }).end();
        return;
      }
      // This server binds only to loopback. Explicit opt-in keeps notices out
      // of the static build, the deployed Worker and ordinary review previews.
      if (!process.argv.includes("--local-rentals")) {
        res.writeHead(204).end();
        return;
      }
      const directory = resolve(import.meta.dirname, "../.data/rental-sources");
      try {
        const data = await readLocalNotices(directory);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" });
        res.end(req.method === "HEAD" ? undefined : JSON.stringify(data));
      } catch {
        res.writeHead(503).end();
      }
      return;
    }
    if (url.pathname === "/resolve") {
      const reply = await resolvePin(
        new Request(url, { method: req.method, headers: req.headers }),
      );
      res.writeHead(reply.status, Object.fromEntries(reply.headers));
      res.end(await reply.text());
      return;
    }
    if (devHandler) {
      await devHandler(req, res);
      return;
    }
    if (!["GET", "HEAD"].includes(req.method)) {
      res.writeHead(405);
      res.end();
      return;
    }
    const filename = resolve(
      root,
      "." +
        decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname),
    );
    if (!filename.startsWith(root + sep) || !(await stat(filename)).isFile())
      throw Error();
    res.writeHead(200, {
      "Content-Type": types[extname(filename)] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (req.method === "HEAD") res.end();
    else
      createReadStream(filename)
        .on("error", () => res.destroy())
        .pipe(res);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log("Pinpad · http://127.0.0.1:" + server.address().port),
);

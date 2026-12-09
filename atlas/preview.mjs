import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { resolvePin } from "./worker.mjs";

const port = Number(process.env.STAYKL_ATLAS_PORT || 4181);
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
    const pagePath = url.pathname.replace(/\/$/, "");
    const assetPath = pagePath === "" ? "/index.html" : pagePath === "/morning" ? "/morning.html" : url.pathname;
    const filename = resolve(
      root,
      "." +
        decodeURIComponent(assetPath),
    );
    if (!filename.startsWith(root + sep) || !(await stat(filename)).isFile())
      throw Error();
    res.writeHead(200, {
      "Content-Type": types[extname(filename)] || "application/octet-stream",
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
  console.log("StayKL atlas · http://127.0.0.1:" + server.address().port),
);

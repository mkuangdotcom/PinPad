import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../check-scraper-storage.mjs", import.meta.url));
const secret = "sb_secret_fictional_fixture";
const legacyKey = role =>
  ["fixture", Buffer.from(JSON.stringify({ role })).toString("base64url"), "fixture"].join(".");

async function runCheck(url, key, expectedCode, message) {
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, SUPABASE_URL: url, SUPABASE_SERVICE_KEY: key },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  const [code] = await once(child, "close");
  assert.equal(code, expectedCode, output);
  assert.match(output, message);
  if (key) assert.ok(!output.includes(key));
  assert.ok(!output.includes(url));
}

test("the storage check accepts server keys, reads only headers, and rejects false successes", async () => {
  const requests = [];
  let status = 200;
  let includeRange = true;
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, headers: req.headers });
    res.writeHead(status, {
      ...(includeRange && { "Content-Range": "*/*" }),
      ...(status === 302 && { Location: "/unexpected" }),
    }).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  try {
    await runCheck(url, secret, 0, /read-only check/);
    assert.equal(requests[0].headers.apikey, secret);
    assert.equal(requests[0].headers.authorization, undefined);
    const legacy = legacyKey("service_role");
    await runCheck(url, legacy, 0, /read-only check/);
    assert.equal(requests[1].headers.apikey, legacy);
    assert.equal(requests[1].headers.authorization, "Bearer " + legacy);
    for (const key of [legacyKey("anon"), "sb_publishable_fixture", "invalid"]) {
      await runCheck(url, key, 1, /must contain a Supabase secret key/);
    }
    await runCheck(url, "", 1, /Set both/);
    await runCheck("invalid_url", secret, 1, /project URL/);
    assert.equal(requests.length, 2);

    for (status of [401, 403, 404, 503]) {
      await runCheck(url, secret, 1, new RegExp("HTTP " + status));
    }
    status = 302;
    await runCheck(url, secret, 1, /Could not reach/);
    status = 200;
    includeRange = false;
    await runCheck(url, secret, 1, /did not return a listings table response/);
    assert.equal(requests.length, 8);
    for (const req of requests) {
      assert.equal(req.method, "HEAD");
      assert.equal(req.url, "/rest/v1/listings?select=id&limit=0");
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

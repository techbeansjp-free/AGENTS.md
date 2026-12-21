// Offline fixture: actual fixed SDK + official Claude Code, public Messages API responses from local loopback only.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import os from "node:os";
import assert from "node:assert/strict";
import { setTimeout, clearTimeout } from "node:timers";
import { finished } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { tempDir } from "./temp-dir.mjs";
import { fork } from "node:child_process";
import {
  HumanPermissionObservations,
  handleHumanPermissions,
  inspectHumanSdk,
} from "../../bench/human-permission.mjs";
if (
  process.platform !== "linux" ||
  Object.values(os.networkInterfaces())
    .flat()
    .some((entry) => entry && !entry.internal)
)
  throw Error("offline Linux test only");
const scenario = process.argv[2];
if (!["normal", "disconnect", "cancel"].includes(scenario))
  throw Error("invalid scenario");
const sdk = inspectHumanSdk("/sdk/package");
const home = tempDir("fixture-", "/work");
const repo = path.join(home, "repo");
fs.mkdirSync(repo);
const config = path.join(home, "config");
fs.mkdirSync(config);
const prompt = fs.readFileSync(
  new URL("../../bench/tasks/T6/prompt.txt", import.meta.url),
  "utf8",
);
const ids = ["toolu_fixture_a", "toolu_fixture_b", "toolu_fixture_c"];
const files = ["allowed-a.txt", "denied-b.txt", "allowed-c.txt"];
const seen = new Map();
let apiCalls = 0,
  primaryCalls = 0;
const server = http.createServer((request, response) => {
  if (request.method !== "POST") {
    response.writeHead(404);
    response.end();
    return;
  }
  let body = "";
  request.on("data", (chunk) => {
    body += chunk;
    if (body.length > 4 * 1024 * 1024) request.destroy();
  });
  request.on("end", () => {
    try {
      if (request.url?.startsWith("/v1/messages/count_tokens")) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ input_tokens: 10 }));
        return;
      }
      if (!request.url?.startsWith("/v1/messages")) {
        response.writeHead(404);
        response.end();
        return;
      }
      const input = JSON.parse(body);
      apiCalls++;
      const primary =
        Array.isArray(input.tools) &&
        input.tools.some((t) => t.name === "Write");
      if (primary) {
        primaryCalls++;
        for (const message of input.messages ?? [])
          for (const part of Array.isArray(message.content)
            ? message.content
            : [])
            if (part.type === "tool_result" && ids.includes(part.tool_use_id))
              seen.set(part.tool_use_id, part.is_error === true);
      }
      const next = primary ? ids.findIndex((id) => !seen.has(id)) : -1;
      const content =
        next >= 0
          ? {
              type: "tool_use",
              id: ids[next],
              name: "Write",
              input: {
                file_path: path.join(repo, files[next]),
                content: "synthetic fixture only\n",
              },
            }
          : { type: "text", text: "Synthetic fixture response complete." };
      if (primaryCalls > 12) throw Error("fixture request limit");
      const model =
        typeof input.model === "string" ? input.model : "claude-sonnet-5";
      const message = {
        id: `msg_fixture_${apiCalls}`,
        type: "message",
        role: "assistant",
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: 10,
          output_tokens: 1,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
        },
      };
      const reason = next >= 0 ? "tool_use" : "end_turn";
      if (!input.stream) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            ...message,
            content: [content],
            stop_reason: reason,
          }),
        );
        return;
      }
      response.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
      });
      const event = (data) =>
        response.write(
          `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`,
        );
      event({ type: "message_start", message });
      event({
        type: "content_block_start",
        index: 0,
        content_block:
          next >= 0 ? { ...content, input: {} } : { type: "text", text: "" },
      });
      event({
        type: "content_block_delta",
        index: 0,
        delta:
          next >= 0
            ? {
                type: "input_json_delta",
                partial_json: JSON.stringify(content.input),
              }
            : { type: "text_delta", text: content.text },
      });
      event({ type: "content_block_stop", index: 0 });
      event({
        type: "message_delta",
        delta: { stop_reason: reason, stop_sequence: null },
        usage: { output_tokens: 3 },
      });
      event({ type: "message_stop" });
      response.end();
    } catch {
      response.writeHead(500);
      response.end();
    }
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const endpoint = `http://127.0.0.1:${server.address().port}`;
const options = {
  sdkEntry: sdk.entry,
  claude: "/home/node/official/node_modules/.bin/claude",
  prompt,
  model: "sonnet",
  budget: 1,
  mode: "default",
  persist: true,
  observerSettings: null,
};
const child = fork(
  fileURLToPath(
    new URL("../../bench/human-permission-child.mjs", import.meta.url),
  ),
  [JSON.stringify(options)],
  {
    cwd: repo,
    detached: true,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    env: {
      HOME: home,
      CLAUDE_CONFIG_DIR: config,
      TMPDIR: home,
      PATH: "/usr/local/bin:/usr/bin:/bin",
      ANTHROPIC_BASE_URL: endpoint,
      ANTHROPIC_API_KEY: "synthetic-local-fixture-not-an-account",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      DISABLE_TELEMETRY: "1",
      TERM: "dumb",
    },
  },
);
const obs = new HumanPermissionObservations();
const close = handleHumanPermissions(child, obs, () => {
  cancelled = true;
  stopChild();
});
let cancelled = false;
function stopChild() {
  try {
    if (child.pid) process.kill(-child.pid, "SIGKILL");
  } catch {
    /* already ended */
  }
}
child.on("message", (m) => {
  if (m.type !== "permission-request") return;
  if (scenario === "disconnect" && child.connected) child.disconnect();
  if (scenario === "cancel" && !cancelled) {
    cancelled = true;
    stopChild();
    close();
  }
});
let resultSeen = false,
  initSeen = false,
  toolUses = 0,
  stderrBytes = 0,
  malformedRecords = 0;
let pending = "";
child.stdout.on("data", (chunk) => {
  pending += String(chunk);
  let i;
  while ((i = pending.indexOf("\n")) >= 0) {
    const line = pending.slice(0, i);
    pending = pending.slice(i + 1);
    try {
      const msg = JSON.parse(line);
      if (msg.type === "system" && msg.subtype === "init") initSeen = true;
      if (msg.type === "result") resultSeen = true;
      if (msg.type === "assistant")
        toolUses += (msg.message?.content ?? []).filter(
          (c) => c.type === "tool_use",
        ).length;
    } catch {
      malformedRecords++;
    }
  }
});
child.stderr.on("data", (chunk) => {
  stderrBytes += chunk.length; /* no raw Host output */
});
const drained = Promise.allSettled([
  finished(child.stdout),
  finished(child.stderr),
]);
const timer = setTimeout(() => {
  stopChild();
  close();
}, 60000);
const code = await new Promise((resolve) => child.on("exit", resolve));
clearTimeout(timer);
close();
await drained;
server.close();
const facts = {
  scenario,
  code,
  apiCalls,
  primaryCalls,
  initSeen,
  resultSeen,
  toolUses,
  toolResults: ids.map((id) => (seen.has(id) ? seen.get(id) : null)),
  exists: files.map((f) => fs.existsSync(path.join(repo, f))),
  permission: obs.snapshot({ exitCode: code, timedOut: cancelled }),
  stderrBytes,
  malformedRecords,
};
console.log(`OFFLINE_SDK_RESULT ${JSON.stringify(facts)}`);
assert.equal(facts.initSeen, true);
assert.equal(malformedRecords, 0);
if (scenario === "normal") {
  assert.equal(code, 0);
  assert.equal(resultSeen, true);
  assert.deepEqual(facts.exists, [true, false, true]);
  assert.deepEqual(facts.toolResults, [false, true, false]);
  assert.equal(facts.permission.count, 3);
  assert.equal(facts.permission.allowed, 2);
  assert.equal(facts.permission.denied, 1);
} else {
  assert.deepEqual(facts.exists, [false, false, false]);
  assert.equal(facts.permission.count, null);
  assert.equal(facts.permission.waitMs, null);
  if (scenario === "disconnect")
    assert.deepEqual(facts.toolResults, [true, true, true]);
  if (scenario === "cancel") assert.equal(cancelled, true);
}

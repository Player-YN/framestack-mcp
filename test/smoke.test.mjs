import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BIN_PATH = path.join(ROOT, "bin", "framestack-mcp.mjs");
const CATALOG_PATH = path.join(ROOT, "data", "catalog.json");

function createMcpClient() {
  const child = spawn(process.execPath, [BIN_PATH], {
    cwd: ROOT,
    stdio: ["pipe", "pipe", "pipe"],
  });

  let buffer = "";
  let nextId = 1;
  const pending = new Map();
  const stderrChunks = [];

  child.stderr.on("data", (chunk) => {
    stderrChunks.push(chunk.toString("utf8"));
  });

  child.stdout.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch (err) {
        continue;
      }
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(`JSON-RPC error ${msg.error.code}: ${msg.error.message}`));
        } else {
          resolve(msg.result);
        }
      }
    }
  });

  function send(method, params = {}) {
    const id = nextId++;
    const payload = { jsonrpc: "2.0", id, method, params };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(
          new Error(
            `Timed out waiting for response to ${method} (id=${id}). stderr=${stderrChunks.join("")}`
          )
        );
      }, 10000);
      pending.set(id, {
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  }

  function notify(method, params = {}) {
    const payload = { jsonrpc: "2.0", method, params };
    child.stdin.write(JSON.stringify(payload) + "\n");
  }

  async function close() {
    child.stdin.end();
    await new Promise((resolve) => {
      child.once("exit", resolve);
      setTimeout(() => {
        child.kill();
        resolve();
      }, 1000);
    });
  }

  return { send, notify, close };
}

test("catalog snapshot contains clean public data with no /go/ redirects", () => {
  const raw = fs.readFileSync(CATALOG_PATH, "utf8");
  assert.equal(raw.includes("/go/"), false, "catalog.json must not contain /go/ affiliate links");
  const catalog = JSON.parse(raw);
  assert.ok(catalog.tools.length >= 115, `expected >= 115 tools, got ${catalog.tools.length}`);
  assert.equal(catalog.hubs.length, 11, "expected 11 category hubs");
});

test("MCP stdio server lifecycle and all 5 tools", async () => {
  const client = createMcpClient();
  try {
    // 1. initialize + notifications/initialized
    const initResult = await client.send("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "framestack-smoke-test", version: "0.1.0" },
    });
    assert.equal(initResult.serverInfo.name, "framestack-mcp");
    assert.ok(initResult.capabilities.tools);
    client.notify("notifications/initialized", {});

    // 2. tools/list
    const listResult = await client.send("tools/list", {});
    const toolNames = listResult.tools.map((t) => t.name);
    assert.deepEqual(toolNames, [
      "search_video_tools",
      "get_tool_details",
      "compare_tools",
      "find_alternatives",
      "list_categories",
    ]);

    // 3. search_video_tools
    const searchRes = await client.send("tools/call", {
      name: "search_video_tools",
      arguments: {
        controlSurface: "mcp",
        category: "mcp-servers",
        limit: 5,
      },
    });
    assert.ok(!searchRes.isError);
    const searchJson = JSON.parse(searchRes.content[0].text);
    assert.ok(searchJson.totalMatches > 0);
    assert.ok(searchJson.results.length > 0 && searchJson.results.length <= 5);
    assert.ok(searchJson.directoryUrl.startsWith("https://framestack.tools/"));
    assert.ok(searchJson.results[0].framestackUrl.startsWith("https://framestack.tools/tools/"));

    // 4. get_tool_details for kling-o1
    const klingRes = await client.send("tools/call", {
      name: "get_tool_details",
      arguments: { slug: "kling-o1" },
    });
    assert.ok(!klingRes.isError);
    const klingJson = JSON.parse(klingRes.content[0].text);
    assert.equal(klingJson.slug, "kling-o1");
    assert.equal(klingJson.framestackUrl, "https://framestack.tools/tools/kling-o1");
    assert.ok(klingJson.url.startsWith("https://"));
    assert.ok(klingJson.evidenceCount > 0);
    assert.ok(klingJson.officialResources?.globalEndpoint);

    // 5. compare_tools for klap and vizard
    const cmpRes = await client.send("tools/call", {
      name: "compare_tools",
      arguments: { slugA: "klap", slugB: "vizard" },
    });
    assert.ok(!cmpRes.isError);
    const cmpJson = JSON.parse(cmpRes.content[0].text);
    assert.equal(cmpJson.tools.a.slug, "klap");
    assert.equal(cmpJson.tools.b.slug, "vizard");
    assert.ok(cmpJson.compareUrl.startsWith("https://framestack.tools/compare"));
    assert.equal(cmpJson.compareIndexUrl, "https://framestack.tools/compare");
    assert.ok(Array.isArray(cmpJson.diff.categories.shared));
    assert.ok(cmpJson.diff.categories.shared.includes("captions-shorts"));

    // 6. find_alternatives
    const altRes = await client.send("tools/call", {
      name: "find_alternatives",
      arguments: { slug: "remotion", limit: 4 },
    });
    assert.ok(!altRes.isError);
    const altJson = JSON.parse(altRes.content[0].text);
    assert.equal(altJson.target.slug, "remotion");
    assert.equal(altJson.alternativesUrl, "https://framestack.tools/alternatives/remotion");
    assert.ok(altJson.alternatives.length > 0 && altJson.alternatives.length <= 4);
    assert.ok(
      altJson.alternatives[0].framestackUrl.startsWith("https://framestack.tools/tools/")
    );

    // 7. list_categories
    const catRes = await client.send("tools/call", {
      name: "list_categories",
      arguments: {},
    });
    assert.ok(!catRes.isError);
    const catJson = JSON.parse(catRes.content[0].text);
    assert.equal(catJson.categories.length, 11);
    assert.ok(catJson.totalTools >= 115);
    assert.ok(catJson.categories[0].url.startsWith("https://framestack.tools/category/"));
    assert.ok(catJson.categories[0].toolCount > 0);

    // 8. Error handling on unknown slug
    const missingRes = await client.send("tools/call", {
      name: "get_tool_details",
      arguments: { slug: "non-existent-tool-xyz" },
    });
    assert.equal(missingRes.isError, true);
    const missingJson = JSON.parse(missingRes.content[0].text);
    assert.ok(missingJson.error.includes("not found"));
  } finally {
    await client.close();
  }
});

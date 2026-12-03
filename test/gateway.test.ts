import { test } from "node:test";
import assert from "node:assert/strict";
import { forward, UPSTREAM } from "../src/gateway.ts";

const PUBLIC = "https://mcp.solarvisionos.com";

type Seen = { url: string; method: string; headers: Headers; body: string | null };

function fakeUpstream(response: () => Response = () => new Response("ok")) {
  const seen: Seen[] = [];
  const fetchImpl = async (input: Request) => {
    seen.push({
      url: input.url,
      method: input.method,
      headers: input.headers,
      body: input.body ? await input.text() : null,
    });
    return response();
  };
  return { seen, fetchImpl };
}

test("the root forwards to the SVOS MCP function with method, body, and MCP headers", async () => {
  const { seen, fetchImpl } = fakeUpstream();
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" });
  await forward(
    new Request(`${PUBLIC}/`, {
      method: "POST",
      body,
      headers: {
        authorization: "Bearer abc",
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-session-id": "s1",
        "mcp-protocol-version": "2025-11-25",
        "last-event-id": "e9",
      },
    }),
    fetchImpl,
  );
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, UPSTREAM);
  assert.equal(seen[0].method, "POST");
  assert.equal(seen[0].body, body);
  for (const [k, v] of [
    ["authorization", "Bearer abc"],
    ["content-type", "application/json"],
    ["accept", "application/json, text/event-stream"],
    ["mcp-session-id", "s1"],
    ["mcp-protocol-version", "2025-11-25"],
    ["last-event-id", "e9"],
  ]) assert.equal(seen[0].headers.get(k), v, k);
});

test("the upstream is the live SVOS MCP function", () => {
  assert.equal(UPSTREAM, "https://fyptkzmnknwavaotqkem.supabase.co/functions/v1/mcp");
});

test("the sign-in discovery document is forwarded to the same function", async () => {
  const { seen, fetchImpl } = fakeUpstream();
  await forward(new Request(`${PUBLIC}/.well-known/oauth-protected-resource`), fetchImpl);
  assert.equal(seen[0].url, `${UPSTREAM}/.well-known/oauth-protected-resource`);
});

test("the SDK's function-path discovery address also reaches the discovery document", async () => {
  const { seen, fetchImpl } = fakeUpstream();
  await forward(new Request(`${PUBLIC}/functions/v1/mcp/.well-known/oauth-protected-resource`), fetchImpl);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, `${UPSTREAM}/.well-known/oauth-protected-resource`);
});

test("the query string is kept", async () => {
  const { seen, fetchImpl } = fakeUpstream();
  await forward(new Request(`${PUBLIC}/?a=1&b=two`), fetchImpl);
  assert.equal(seen[0].url, `${UPSTREAM}?a=1&b=two`);
});

test("GET, DELETE, and OPTIONS are forwarded too", async () => {
  for (const method of ["GET", "DELETE", "OPTIONS"]) {
    const { seen, fetchImpl } = fakeUpstream();
    await forward(new Request(`${PUBLIC}/`, { method }), fetchImpl);
    assert.equal(seen[0].method, method);
  }
});

test("any other path is refused without calling upstream, so this is not an open proxy", async () => {
  for (const path of [
    "/route-recompute",
    "/functions/v1/notion-proxy",
    "/../route-recompute",
    "/%2e%2e/route-recompute",
    "/.well-known/oauth-protected-resource/../../x",
    "/.well-known/oauth-authorization-server",
    "/mcp",
    "/functions/v1/mcp",
    "/functions/v1/mcp/other",
    "/functions/v1/route-recompute",
    "//evil.example.com/",
  ]) {
    const { seen, fetchImpl } = fakeUpstream();
    const res = await forward(new Request(`${PUBLIC}${path}`), fetchImpl);
    assert.equal(res.status, 404, path);
    assert.equal(seen.length, 0, path);
  }
});

test("cookies and the public Host are not passed upstream", async () => {
  const { seen, fetchImpl } = fakeUpstream();
  await forward(
    new Request(`${PUBLIC}/`, { headers: { cookie: "session=x", host: "mcp.solarvisionos.com" } }),
    fetchImpl,
  );
  assert.equal(seen[0].headers.get("cookie"), null);
  assert.equal(seen[0].headers.get("host"), null);
});

test("status and sign-in challenge pass back unchanged", async () => {
  const challenge = 'Bearer realm="mcp", resource_metadata="https://mcp.solarvisionos.com/.well-known/oauth-protected-resource"';
  const { fetchImpl } = fakeUpstream(
    () => new Response("no", { status: 401, headers: { "www-authenticate": challenge, "mcp-session-id": "s2" } }),
  );
  const res = await forward(new Request(`${PUBLIC}/`, { method: "POST", body: "{}" }), fetchImpl);
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("www-authenticate"), challenge);
  assert.equal(res.headers.get("mcp-session-id"), "s2");
});

test("compression and length headers are dropped because fetch already decoded the body", async () => {
  const { fetchImpl } = fakeUpstream(
    () => new Response("hello", { headers: { "content-encoding": "gzip", "content-length": "99" } }),
  );
  const res = await forward(new Request(`${PUBLIC}/`), fetchImpl);
  assert.equal(res.headers.get("content-encoding"), null);
  assert.equal(res.headers.get("content-length"), null);
  assert.equal(await res.text(), "hello");
});

test("streamed responses pass through chunk by chunk", async () => {
  const enc = new TextEncoder();
  let pushSecond: () => void = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode("event: message\ndata: 1\n\n"));
      pushSecond = () => { c.enqueue(enc.encode("data: 2\n\n")); c.close(); };
    },
  });
  const { fetchImpl } = fakeUpstream(
    () => new Response(stream, { headers: { "content-type": "text/event-stream" } }),
  );
  const res = await forward(new Request(`${PUBLIC}/`), fetchImpl);
  assert.equal(res.headers.get("content-type"), "text/event-stream");
  const reader = res.body!.getReader();
  const first = await reader.read();
  assert.equal(new TextDecoder().decode(first.value), "event: message\ndata: 1\n\n");
  pushSecond();
  const second = await reader.read();
  assert.equal(new TextDecoder().decode(second.value), "data: 2\n\n");
});

test("an unreachable upstream returns 502, not a crash", async () => {
  const res = await forward(new Request(`${PUBLIC}/`), async () => { throw new Error("down"); });
  assert.equal(res.status, 502);
});

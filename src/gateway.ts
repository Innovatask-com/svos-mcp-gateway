// Forwards https://mcp.solarvisionos.com to the Solar Vision OS MCP server.
// Only the MCP endpoint itself ("/") and its sign-in discovery document
// are served. Everything else gets a 404, so this can never be used
// to reach other SVOS functions.

export const UPSTREAM = "https://fyptkzmnknwavaotqkem.supabase.co/functions/v1/mcp";

const DISCOVERY = "/.well-known/oauth-protected-resource";

// Public path -> path under UPSTREAM. The SDK advertises its discovery
// document under the Supabase function path, so that spelling is mapped too.
const ROUTES = new Map<string, string>([
  ["/", ""],
  [DISCOVERY, DISCOVERY],
  ["/functions/v1/mcp" + DISCOVERY, DISCOVERY],
]);

// Headers that describe one hop of the connection, or that must not leave
// this domain, are not copied upstream.
const DROP_REQUEST = [
  "host", "cookie", "connection", "keep-alive", "proxy-authorization",
  "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "content-length",
];

// fetch() hands back an already-decoded body, so these would be wrong.
const DROP_RESPONSE = ["content-encoding", "content-length", "transfer-encoding", "connection"];

type Fetch = (request: Request) => Promise<Response>;

export async function forward(request: Request, fetchImpl: Fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  const suffix = ROUTES.get(url.pathname);
  if (suffix === undefined) {
    return new Response("Not found", { status: 404 });
  }

  const target = UPSTREAM + suffix + url.search;

  const headers = new Headers(request.headers);
  for (const name of DROP_REQUEST) headers.delete(name);

  const hasBody = request.method !== "GET" && request.method !== "HEAD" && request.body !== null;
  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers,
    redirect: "manual",
  };
  if (hasBody) {
    init.body = request.body;
    init.duplex = "half";
  }

  let upstream: Response;
  try {
    upstream = await fetchImpl(new Request(target, init));
  } catch {
    return new Response("Solar Vision OS is unreachable right now. Try again in a moment.", { status: 502 });
  }

  const out = new Headers(upstream.headers);
  for (const name of DROP_RESPONSE) out.delete(name);
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: out,
  });
}

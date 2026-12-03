# svos-mcp-gateway

<p>
  <img alt="License: Proprietary" src="https://img.shields.io/badge/license-Proprietary-B3470A?style=flat-square">
  <img alt="Netlify Edge Functions" src="https://img.shields.io/badge/runtime-Netlify%20Edge-14110D?style=flat-square">
  <img alt="MCP: Streamable HTTP" src="https://img.shields.io/badge/MCP-Streamable%20HTTP-F8761F?style=flat-square">
  <a href="https://github.com/Innovatask-com"><img alt="Built by Innovatask LLC" src="https://img.shields.io/badge/built%20by-Innovatask%20LLC-14110D?style=flat-square"></a>
</p>

The branded front door for the Solar Vision OS MCP server: **`https://mcp.solarvisionos.com`**.

AI assistants (Claude, ChatGPT, Grok) connect to this address. The gateway forwards each call, unchanged and unstored, to the SVOS MCP server, which does all sign-in checks and data access.

## How it works

```mermaid
flowchart LR
  ai["Claude · ChatGPT · Grok"]
  gw["mcp.solarvisionos.com<br/>Netlify Edge Function"]
  mcp["SVOS MCP server<br/>Supabase Edge Function"]
  auth["SVOS sign-in<br/>Supabase Auth"]
  ai -->|"MCP calls + sign-in token"| gw
  gw -->|"forwarded as-is, streamed back"| mcp
  ai -.->|"signs in"| auth
  mcp -.->|"verifies the token"| auth
```

## What it forwards

| Public path | Goes to |
|---|---|
| `/` | the SVOS MCP endpoint |
| `/.well-known/oauth-protected-resource` | the sign-in discovery document |
| `/functions/v1/mcp/.well-known/oauth-protected-resource` | the same document (the address the server's sign-in challenge points to) |
| anything else | `404`, never forwarded |

The gateway holds no secrets, stores nothing, and drops cookies and connection headers before forwarding. Streaming responses pass through chunk by chunk. If the server can't be reached, it answers `502`.

## Develop

```bash
npm test   # Node 22.6+
```

The logic lives in `src/gateway.ts`; `netlify/edge-functions/mcp-gateway.ts` only wires it to every path.

## License

Proprietary. Copyright © 2026 Innovatask LLC. All rights reserved. See [LICENSE](LICENSE).

Built and maintained by **[Innovatask LLC](https://github.com/Innovatask-com)**, infrastructure as a service from Puerto Rico.

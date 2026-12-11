# framestack-mcp

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/Node.js-%3E%3D18-brightgreen.svg)](https://nodejs.org/)
[![MCP Server](https://img.shields.io/badge/MCP-Stdio-purple.svg)](https://modelcontextprotocol.io/)
[![FrameStack Directory](https://framestack.tools/api/badge/kling-o1)](https://framestack.tools)
[![FrameStack Catalog](https://img.shields.io/badge/Catalog-117%20Tools%20%7C%20framestack.tools-orange.svg)](https://framestack.tools)
[![Player-YN/framestack-mcp MCP server](https://glama.ai/mcp/servers/Player-YN/framestack-mcp/badges/score.svg)](https://glama.ai/mcp/servers/Player-YN/framestack-mcp)

Official open-source Model Context Protocol (MCP) server for **[FrameStack](https://framestack.tools)** — search, inspect, and compare **117 evidence-verified AI video editing tools, MCP servers, agent skills, APIs, and CLI workflows**.

Every tool attribute in FrameStack (`controlSurface`, `exports`, `autonomy`, `freeTier`, `pricingModel`, `openSource`) is backed by verbatim evidence snippets from official vendor documentation and pricing pages.

## Tools Exposed

| Tool | Description |
| --- | --- |
| `search_video_tools` | Search & filter tools by `query`, `category`, `controlSurface` (`mcp`, `cli`, `skill`, `api`, `sdk`, `plugin`, `app`, `chat`, `no-code`), `freeTier`, `exportFormat` (`xml-premiere`, `resolve`, `fcp`, `mp4`, `json`, etc.), and `limit`. |
| `get_tool_details` | Fetch full verified metadata for a tool by `slug` (e.g. `kling-o1`, `remotion`, `klap`, `auto-editor`), including `pricingModel`, `exports`, official evidence snippets, regional endpoints (`officialResources`), and canonical FrameStack link. |
| `compare_tools` | Side-by-side verified attribute diff between `slugA` and `slugB` (shared vs. unique control surfaces, edit ops, exports, hosting, pricing, open source) with evidence snippets and `https://framestack.tools/compare` link. |
| `find_alternatives` | Find top alternatives to a given tool `slug` ranked by shared categories, control surfaces, edit operations, and evidence count. |
| `list_categories` | List all 11 FrameStack category hubs with tool counts, descriptions, top tools, and `https://framestack.tools/category/<slug>` URLs. |

## Quick Setup

Run directly over stdio via `npx`:

```bash
npx -y framestack-mcp
```

### Claude Code

```bash
claude mcp add framestack -- npx -y framestack-mcp
```

### Cursor

Add to `~/.cursor/mcp.json` (or `.cursor/mcp.json` in your project):

```json
{
  "mcpServers": {
    "framestack": {
      "command": "npx",
      "args": ["-y", "framestack-mcp"]
    }
  }
}
```

### Codex

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.framestack]
command = "npx"
args = ["-y", "framestack-mcp"]
```

### Claude Desktop

Add to your `claude_desktop_config.json`:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "framestack": {
      "command": "npx",
      "args": ["-y", "framestack-mcp"]
    }
  }
}
```

## Try It on Glama

You can browse `framestack-mcp`'s tool definitions, check its quality score, and test the server online with MCP Inspector via its [Glama MCP Server listing](https://glama.ai/mcp/servers/Player-YN/framestack-mcp).

## Example Prompts

- *"Use framestack to find open-source video editing tools with an MCP server or CLI that export to Premiere XML."*
- *"Get verified details and official MCP endpoints for `kling-o1` using FrameStack."*
- *"Compare `klap` vs `vizard` side-by-side and show verified differences."*
- *"Find the closest alternatives to `remotion` and list all FrameStack categories."*

## Local Development & Sync

```bash
git clone https://github.com/Player-YN/framestack-mcp.git
cd framestack-mcp
npm install
npm test
```

Refresh `data/catalog.json` from a local FrameStack checkout or from `https://framestack.tools/sitemap.xml`:

```bash
npm run sync
# or force remote sitemap check:
node scripts/sync.mjs --remote
```

## Links

- **FrameStack Directory**: [https://framestack.tools](https://framestack.tools)
- **Side-by-Side Tool Comparisons**: [https://framestack.tools/compare](https://framestack.tools/compare)
- **Video Editing MCP Servers**: [https://framestack.tools/category/mcp-servers](https://framestack.tools/category/mcp-servers)
- **Awesome AI Video Agents List**: [https://github.com/Player-YN/awesome-ai-video-agents](https://github.com/Player-YN/awesome-ai-video-agents)
- **Built by ExGrowth**: [https://exgrowth.tech](https://exgrowth.tech)
- **OutboundMCP**: [https://outboundmcp.com](https://outboundmcp.com)

## License

[MIT](LICENSE) © 2026 ExGrowth LLC

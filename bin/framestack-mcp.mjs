#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.resolve(__dirname, "..", "data", "catalog.json");
const PKG_PATH = path.resolve(__dirname, "..", "package.json");
const BASE_URL = "https://framestack.tools";

const pkg = JSON.parse(fs.readFileSync(PKG_PATH, "utf8"));
const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));

const tools = Array.isArray(catalog.tools) ? catalog.tools : [];
const hubs = Array.isArray(catalog.hubs) ? catalog.hubs : [];
const comparePairs = Array.isArray(catalog.comparePairs) ? catalog.comparePairs : [];

const bySlug = new Map(tools.map((t) => [t.slug.toLowerCase(), t]));
const byName = new Map(tools.map((t) => [t.name.toLowerCase(), t]));

function evidenceCount(tool) {
  return Object.keys(tool.evidence ?? {}).length;
}

function resolveTool(input) {
  if (!input || typeof input !== "string") return undefined;
  const key = input.trim().toLowerCase();
  return bySlug.get(key) ?? byName.get(key);
}

function suggestSlugs(input, limit = 5) {
  const q = String(input ?? "").trim().toLowerCase();
  if (!q) return tools.slice(0, limit).map((t) => t.slug);
  return tools
    .filter(
      (t) =>
        t.slug.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q)
    )
    .slice(0, limit)
    .map((t) => t.slug);
}

function summarizeTool(tool) {
  return {
    slug: tool.slug,
    name: tool.name,
    summary: tool.summary,
    url: tool.url,
    pricingUrl: tool.pricingUrl ?? null,
    framestackUrl: tool.framestackUrl ?? `${BASE_URL}/tools/${tool.slug}`,
    categories: tool.categories ?? [],
    controlSurface: tool.controlSurface ?? [],
    autonomy: tool.autonomy ?? null,
    exports: tool.exports ?? [],
    hosting: tool.hosting ?? [],
    pricingModel: tool.pricingModel ?? [],
    freeTier: tool.freeTier ?? null,
    openSource: Boolean(tool.openSource),
    license: tool.license ?? null,
    verified_at: tool.verified_at ?? null,
    evidenceCount: evidenceCount(tool),
  };
}

function scoreSearchMatch(tool, tokens) {
  if (tokens.length === 0) return evidenceCount(tool);
  const name = tool.name.toLowerCase();
  const slug = tool.slug.toLowerCase();
  const summary = `${tool.summary ?? ""} ${tool.summaryZh ?? ""}`.toLowerCase();
  const haystack = [
    slug,
    name,
    summary,
    tool.url ?? "",
    ...(tool.categories ?? []),
    ...(tool.controlSurface ?? []),
    ...(tool.editOps ?? []),
    ...(tool.exports ?? []),
    ...(tool.hosting ?? []),
    ...(tool.pricingModel ?? []),
    tool.license ?? "",
  ]
    .join(" ")
    .toLowerCase();

  let score = 0;
  for (const token of tokens) {
    if (!haystack.includes(token)) return -1;
    if (slug === token || name === token) score += 50;
    else if (slug.includes(token) || name.includes(token)) score += 20;
    else if ((tool.controlSurface ?? []).some((v) => v.toLowerCase() === token)) score += 12;
    else if ((tool.categories ?? []).some((v) => v.toLowerCase() === token)) score += 10;
    else score += 4;
  }
  return score + evidenceCount(tool) * 0.5;
}

function handleSearchVideoTools(args = {}) {
  const query = typeof args.query === "string" ? args.query.trim() : "";
  const category = typeof args.category === "string" ? args.category.trim().toLowerCase() : "";
  const controlSurface =
    typeof args.controlSurface === "string" ? args.controlSurface.trim().toLowerCase() : "";
  const freeTier = typeof args.freeTier === "boolean" ? args.freeTier : undefined;
  const exportFormat =
    typeof args.exportFormat === "string" ? args.exportFormat.trim().toLowerCase() : "";
  const limitRaw = typeof args.limit === "number" ? args.limit : 10;
  const limit = Math.max(1, Math.min(50, Math.floor(limitRaw)));

  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const matched = [];
  for (const tool of tools) {
    if (
      category &&
      !(tool.categories ?? []).some((c) => c.toLowerCase() === category)
    ) {
      continue;
    }
    if (
      controlSurface &&
      !(tool.controlSurface ?? []).some((c) => c.toLowerCase() === controlSurface)
    ) {
      continue;
    }
    if (freeTier === true && tool.freeTier !== true) continue;
    if (freeTier === false && tool.freeTier === true) continue;
    if (
      exportFormat &&
      !(tool.exports ?? []).some((e) => e.toLowerCase() === exportFormat)
    ) {
      continue;
    }

    const matchScore = scoreSearchMatch(tool, tokens);
    if (matchScore < 0) continue;
    matched.push({ tool, matchScore });
  }

  matched.sort(
    (a, b) =>
      b.matchScore - a.matchScore ||
      evidenceCount(b.tool) - evidenceCount(a.tool) ||
      a.tool.name.localeCompare(b.tool.name)
  );

  const results = matched.slice(0, limit).map((m) => summarizeTool(m.tool));

  return {
    totalMatches: matched.length,
    returned: results.length,
    filters: {
      ...(query ? { query } : {}),
      ...(category ? { category } : {}),
      ...(controlSurface ? { controlSurface } : {}),
      ...(freeTier !== undefined ? { freeTier } : {}),
      ...(exportFormat ? { exportFormat } : {}),
      limit,
    },
    directoryUrl: category
      ? `${BASE_URL}/category/${category}`
      : `${BASE_URL}/tools`,
    results,
  };
}

function handleGetToolDetails(args = {}) {
  const tool = resolveTool(args.slug);
  if (!tool) {
    const suggestions = suggestSlugs(args.slug);
    return {
      isError: true,
      payload: {
        error: `Tool not found for slug "${args.slug ?? ""}".`,
        suggestions,
        directoryUrl: `${BASE_URL}/tools`,
      },
    };
  }

  const relatedComparePairs = comparePairs
    .filter((p) => p.a === tool.slug || p.b === tool.slug)
    .map((p) => ({
      slug: p.slug,
      otherSlug: p.a === tool.slug ? p.b : p.a,
      url: p.url ?? `${BASE_URL}/compare/${p.slug}`,
      curated: Boolean(p.curated),
    }));

  const evidenceUrls = [tool.url];
  if (tool.pricingUrl && tool.pricingUrl !== tool.url) evidenceUrls.push(tool.pricingUrl);
  if (tool.agent_features_source) evidenceUrls.push(tool.agent_features_source);

  return {
    isError: false,
    payload: {
      slug: tool.slug,
      name: tool.name,
      url: tool.url,
      pricingUrl: tool.pricingUrl ?? null,
      framestackUrl: tool.framestackUrl ?? `${BASE_URL}/tools/${tool.slug}`,
      alternativesUrl: tool.alternativesUrl ?? `${BASE_URL}/alternatives/${tool.slug}`,
      summary: tool.summary,
      ...(tool.summaryZh ? { summaryZh: tool.summaryZh } : {}),
      categories: tool.categories ?? [],
      controlSurface: tool.controlSurface ?? [],
      autonomy: tool.autonomy ?? null,
      editOps: tool.editOps ?? [],
      inputs: tool.inputs ?? [],
      exports: tool.exports ?? [],
      hosting: tool.hosting ?? [],
      pricingModel: tool.pricingModel ?? [],
      freeTier: tool.freeTier ?? null,
      apiPricing: tool.apiPricing ?? null,
      openSource: Boolean(tool.openSource),
      license: tool.license ?? null,
      verified_at: tool.verified_at ?? null,
      agent_features_since: tool.agent_features_since ?? null,
      agent_features_source: tool.agent_features_source ?? null,
      evidenceCount: evidenceCount(tool),
      evidenceUrls,
      evidence: tool.evidence ?? {},
      ...(tool.officialResources ? { officialResources: tool.officialResources } : {}),
      ...(tool.demo ? { demo: tool.demo } : {}),
      relatedComparePairs,
    },
  };
}

function diffArrayField(aList = [], bList = []) {
  const aSet = new Set(aList);
  const bSet = new Set(bList);
  return {
    shared: aList.filter((x) => bSet.has(x)),
    onlyA: aList.filter((x) => !bSet.has(x)),
    onlyB: bList.filter((x) => !aSet.has(x)),
  };
}

function diffScalarField(aVal, bVal) {
  return {
    a: aVal ?? null,
    b: bVal ?? null,
    same: (aVal ?? null) === (bVal ?? null),
  };
}

function handleCompareTools(args = {}) {
  const toolA = resolveTool(args.slugA);
  const toolB = resolveTool(args.slugB);

  if (!toolA || !toolB) {
    return {
      isError: true,
      payload: {
        error: [
          !toolA ? `Tool not found for slugA "${args.slugA ?? ""}"` : null,
          !toolB ? `Tool not found for slugB "${args.slugB ?? ""}"` : null,
        ]
          .filter(Boolean)
          .join("; "),
        suggestionsA: !toolA ? suggestSlugs(args.slugA) : undefined,
        suggestionsB: !toolB ? suggestSlugs(args.slugB) : undefined,
        compareUrl: `${BASE_URL}/compare`,
      },
    };
  }

  const matchedPair = comparePairs.find(
    (p) =>
      (p.a === toolA.slug && p.b === toolB.slug) ||
      (p.a === toolB.slug && p.b === toolA.slug)
  );

  const pairUrl = matchedPair
    ? `${BASE_URL}/compare/${matchedPair.slug}`
    : null;

  return {
    isError: false,
    payload: {
      compareUrl: pairUrl ?? `${BASE_URL}/compare`,
      compareIndexUrl: `${BASE_URL}/compare`,
      ...(pairUrl ? { pairCompareUrl: pairUrl, curatedPair: Boolean(matchedPair.curated) } : {}),
      tools: {
        a: {
          slug: toolA.slug,
          name: toolA.name,
          summary: toolA.summary,
          url: toolA.url,
          pricingUrl: toolA.pricingUrl ?? null,
          framestackUrl: toolA.framestackUrl ?? `${BASE_URL}/tools/${toolA.slug}`,
          verified_at: toolA.verified_at ?? null,
          evidenceCount: evidenceCount(toolA),
        },
        b: {
          slug: toolB.slug,
          name: toolB.name,
          summary: toolB.summary,
          url: toolB.url,
          pricingUrl: toolB.pricingUrl ?? null,
          framestackUrl: toolB.framestackUrl ?? `${BASE_URL}/tools/${toolB.slug}`,
          verified_at: toolB.verified_at ?? null,
          evidenceCount: evidenceCount(toolB),
        },
      },
      diff: {
        categories: diffArrayField(toolA.categories, toolB.categories),
        controlSurface: diffArrayField(toolA.controlSurface, toolB.controlSurface),
        autonomy: diffScalarField(toolA.autonomy, toolB.autonomy),
        editOps: diffArrayField(toolA.editOps, toolB.editOps),
        inputs: diffArrayField(toolA.inputs, toolB.inputs),
        exports: diffArrayField(toolA.exports, toolB.exports),
        hosting: diffArrayField(toolA.hosting, toolB.hosting),
        pricingModel: diffArrayField(toolA.pricingModel, toolB.pricingModel),
        freeTier: diffScalarField(toolA.freeTier, toolB.freeTier),
        apiPricing: diffScalarField(toolA.apiPricing, toolB.apiPricing),
        openSource: diffScalarField(Boolean(toolA.openSource), Boolean(toolB.openSource)),
        license: diffScalarField(toolA.license, toolB.license),
        agent_features_since: diffScalarField(
          toolA.agent_features_since,
          toolB.agent_features_since
        ),
        verified_at: diffScalarField(toolA.verified_at, toolB.verified_at),
      },
      evidence: {
        [toolA.slug]: toolA.evidence ?? {},
        [toolB.slug]: toolB.evidence ?? {},
      },
    },
  };
}

function handleFindAlternatives(args = {}) {
  const tool = resolveTool(args.slug);
  if (!tool) {
    return {
      isError: true,
      payload: {
        error: `Tool not found for slug "${args.slug ?? ""}".`,
        suggestions: suggestSlugs(args.slug),
        directoryUrl: `${BASE_URL}/alternatives`,
      },
    };
  }

  const limitRaw = typeof args.limit === "number" ? args.limit : 6;
  const limit = Math.max(1, Math.min(20, Math.floor(limitRaw)));

  const scored = tools
    .filter((other) => other.slug !== tool.slug)
    .map((other) => {
      const sharedCategories = (other.categories ?? []).filter((c) =>
        (tool.categories ?? []).includes(c)
      );
      const sharedControlSurfaces = (other.controlSurface ?? []).filter((c) =>
        (tool.controlSurface ?? []).includes(c)
      );
      const sharedEditOps = (other.editOps ?? []).filter((op) =>
        (tool.editOps ?? []).includes(op)
      );
      const similarityScore =
        sharedCategories.length * 3 + sharedControlSurfaces.length;
      return {
        other,
        sharedCategories,
        sharedControlSurfaces,
        sharedEditOps,
        similarityScore,
      };
    })
    .filter((x) => x.similarityScore > 0)
    .sort(
      (a, b) =>
        b.similarityScore - a.similarityScore ||
        b.sharedEditOps.length - a.sharedEditOps.length ||
        evidenceCount(b.other) - evidenceCount(a.other) ||
        a.other.name.localeCompare(b.other.name)
    );

  // Prefer the catalog threshold (>= 3) when available, otherwise return best overlaps
  const strong = scored.filter((x) => x.similarityScore >= 3);
  const picked = (strong.length > 0 ? strong : scored).slice(0, limit);

  return {
    isError: false,
    payload: {
      target: {
        slug: tool.slug,
        name: tool.name,
        url: tool.url,
        framestackUrl: tool.framestackUrl ?? `${BASE_URL}/tools/${tool.slug}`,
        categories: tool.categories ?? [],
        controlSurface: tool.controlSurface ?? [],
      },
      alternativesUrl: tool.alternativesUrl ?? `${BASE_URL}/alternatives/${tool.slug}`,
      totalFound: picked.length,
      alternatives: picked.map((item) => ({
        ...summarizeTool(item.other),
        similarityScore: item.similarityScore,
        sharedCategories: item.sharedCategories,
        sharedControlSurfaces: item.sharedControlSurfaces,
        sharedEditOps: item.sharedEditOps,
      })),
    },
  };
}

function handleListCategories() {
  const categories = hubs.map((hub) => {
    const inHub = tools.filter((t) => (t.categories ?? []).includes(hub.slug));
    return {
      slug: hub.slug,
      title: hub.title,
      titleZh: hub.titleZh,
      keyword: hub.keyword,
      intro: hub.intro,
      toolCount: inHub.length,
      url: hub.url ?? `${BASE_URL}/category/${hub.slug}`,
      topTools: inHub.slice(0, 5).map((t) => ({
        slug: t.slug,
        name: t.name,
        framestackUrl: t.framestackUrl ?? `${BASE_URL}/tools/${t.slug}`,
      })),
    };
  });

  return {
    totalTools: tools.length,
    totalCategories: categories.length,
    directoryUrl: BASE_URL,
    syncedAt: catalog.syncedAt ?? null,
    categories,
  };
}

const TOOL_DEFINITIONS = [
  {
    name: "search_video_tools",
    description:
      "Search and filter 115+ evidence-verified AI video editing tools, MCP servers, agent skills, APIs, and CLI workflows from FrameStack.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Optional free-text search query (matches name, slug, summary, editOps, exports, categories, domain).",
        },
        category: {
          type: "string",
          description:
            "Optional FrameStack category hub slug (e.g. 'mcp-servers', 'agent-skills', 'chat-editors', 'code-frameworks', 'video-apis', 'nle-plugins', 'silence-cutters', 'captions-shorts', 'prompt-to-video', 'generative-edit', 'agent-native-editors').",
        },
        controlSurface: {
          type: "string",
          description:
            "Optional control surface filter (e.g. 'mcp', 'cli', 'skill', 'api', 'sdk', 'plugin', 'app', 'chat', 'no-code', 'scripting-api').",
        },
        freeTier: {
          type: "boolean",
          description:
            "Optional filter for verified free tier availability (true = confirmed free tier on official pricing page).",
        },
        exportFormat: {
          type: "string",
          description:
            "Optional verified export format filter (e.g. 'mp4', 'xml-premiere', 'premiere', 'resolve', 'fcp', 'fcpxml', 'edl', 'xml', 'json', 'capcut-draft', 'webm').",
        },
        limit: {
          type: "integer",
          description: "Maximum number of results to return (default 10, max 50).",
          minimum: 1,
          maximum: 50,
          default: 10,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_tool_details",
    description:
      "Get complete evidence-verified details for a specific AI video tool on FrameStack by slug, including pricing model, exports, control surfaces, official evidence snippets/URLs, and canonical FrameStack link.",
    inputSchema: {
      type: "object",
      properties: {
        slug: {
          type: "string",
          description:
            "Tool slug (e.g. 'kling-o1', 'remotion', 'klap', 'auto-editor', 'davinci-resolve-mcp').",
        },
      },
      required: ["slug"],
      additionalProperties: false,
    },
  },
  {
    name: "compare_tools",
    description:
      "Compare two AI video editing tools side-by-side across all evidence-verified FrameStack attributes (control surfaces, autonomy, exports, hosting, pricing, open source, and evidence snippets).",
    inputSchema: {
      type: "object",
      properties: {
        slugA: {
          type: "string",
          description: "First tool slug (e.g. 'klap', 'remotion').",
        },
        slugB: {
          type: "string",
          description: "Second tool slug (e.g. 'vizard', 'hyperframes').",
        },
      },
      required: ["slugA", "slugB"],
      additionalProperties: false,
    },
  },
  {
    name: "find_alternatives",
    description:
      "Find top alternatives to a given AI video tool based on shared FrameStack categories, control surfaces, edit operations, and evidence score.",
    inputSchema: {
      type: "object",
      properties: {
        slug: {
          type: "string",
          description: "Target tool slug to find alternatives for.",
        },
        limit: {
          type: "integer",
          description: "Maximum number of alternatives to return (default 6, max 20).",
          minimum: 1,
          maximum: 20,
          default: 6,
        },
      },
      required: ["slug"],
      additionalProperties: false,
    },
  },
  {
    name: "list_categories",
    description:
      "List all 11 FrameStack AI video editing category hubs with tool counts, descriptions, top tools, and category URLs.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
];

const server = new Server(
  {
    name: pkg.name,
    version: pkg.version,
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOL_DEFINITIONS,
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  switch (name) {
    case "search_video_tools": {
      const payload = handleSearchVideoTools(args);
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      };
    }
    case "get_tool_details": {
      const { isError, payload } = handleGetToolDetails(args);
      return {
        isError,
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      };
    }
    case "compare_tools": {
      const { isError, payload } = handleCompareTools(args);
      return {
        isError,
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      };
    }
    case "find_alternatives": {
      const { isError, payload } = handleFindAlternatives(args);
      return {
        isError,
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      };
    }
    case "list_categories": {
      const payload = handleListCategories();
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      };
    }
    default:
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify({ error: `Unknown tool: ${name}` }, null, 2),
          },
        ],
      };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("framestack-mcp fatal error:", err);
  process.exit(1);
});

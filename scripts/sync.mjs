#!/usr/bin/env node
/**
 * Syncs data/catalog.json from a local FrameStack checkout (if present)
 * or falls back to https://framestack.tools/sitemap.xml for public refresh.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(ROOT, "data", "catalog.json");
const BASE_URL = "https://framestack.tools";

function parseArgs(argv) {
  const args = { remote: false, source: process.env.FRAMESTACK_DIR || null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--remote") args.remote = true;
    else if (argv[i] === "--source" && argv[i + 1]) {
      args.source = argv[++i];
    }
  }
  return args;
}

function findLocalRepo(explicitSource) {
  const candidates = [
    explicitSource,
    path.resolve(ROOT, "..", "framestack"),
  ].filter(Boolean);

  for (const dir of candidates) {
    const toolsPath = path.join(dir, "src", "data", "tools.json");
    const hubsPath = path.join(dir, "src", "data", "hubs.ts");
    const catalogPath = path.join(dir, "src", "lib", "catalog.ts");
    if (fs.existsSync(toolsPath) && fs.existsSync(hubsPath) && fs.existsSync(catalogPath)) {
      return { dir, toolsPath, hubsPath, catalogPath };
    }
  }
  return null;
}

function extractHubs(hubsTs) {
  const cleaned = hubsTs
    .replace(/^import\s+type\s+.*?;\s*$/gm, "")
    .replace(/export\s+const\s+hubs\s*:\s*Hub\[\]\s*=/, "const hubs =");
  const sandbox = {};
  vm.runInNewContext(`${cleaned}\nthis.hubs = hubs;`, sandbox);
  return sandbox.hubs;
}

function extractPairSeeds(catalogTs, repoDir) {
  if (repoDir) {
    const compareConfigPath = path.join(repoDir, "src", "data", "compare-config.json");
    if (fs.existsSync(compareConfigPath)) {
      const cfg = JSON.parse(fs.readFileSync(compareConfigPath, "utf8"));
      if (Array.isArray(cfg?.pairSeeds)) return cfg.pairSeeds;
    }
  }
  const match = catalogTs.match(/const\s+pairSeeds\s*:\s*ComparePair\[\]\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return [];
  const sandbox = {};
  vm.runInNewContext(`this.pairSeeds = ${match[1]};`, sandbox);
  return sandbox.pairSeeds;
}

function assertCleanUrl(value, context) {
  if (!value) return value;
  if (/\/go\//i.test(value)) {
    throw new Error(`Refusing to include /go/ affiliate link in ${context}: ${value}`);
  }
  return value;
}

function evidenceScore(tool) {
  return Object.keys(tool.evidence ?? {}).length;
}

function sanitizeTool(raw) {
  const slug = String(raw.slug).trim();
  const tool = {
    slug,
    name: raw.name,
    url: assertCleanUrl(raw.url, `${slug}.url`),
    pricingUrl: assertCleanUrl(raw.pricingUrl ?? null, `${slug}.pricingUrl`),
    framestackUrl: `${BASE_URL}/tools/${slug}`,
    alternativesUrl: `${BASE_URL}/alternatives/${slug}`,
    summary: raw.summary,
    ...(raw.summaryZh ? { summaryZh: raw.summaryZh } : {}),
    categories: Array.isArray(raw.categories) ? raw.categories : [],
    controlSurface: Array.isArray(raw.controlSurface) ? raw.controlSurface : [],
    autonomy: raw.autonomy ?? null,
    editOps: Array.isArray(raw.editOps) ? raw.editOps : [],
    inputs: Array.isArray(raw.inputs) ? raw.inputs : [],
    exports: Array.isArray(raw.exports) ? raw.exports : [],
    hosting: Array.isArray(raw.hosting) ? raw.hosting : [],
    pricingModel: Array.isArray(raw.pricingModel) ? raw.pricingModel : [],
    freeTier: raw.freeTier ?? null,
    apiPricing: raw.apiPricing ?? null,
    openSource: Boolean(raw.openSource),
    license: raw.license ?? null,
    demo: raw.demo ?? null,
    evidence: raw.evidence && typeof raw.evidence === "object" ? raw.evidence : {},
    agent_features_since: raw.agent_features_since ?? null,
    agent_features_source: assertCleanUrl(raw.agent_features_source ?? null, `${slug}.agent_features_source`),
    verified_at: raw.verified_at ?? null,
    ...(raw.officialResources ? { officialResources: raw.officialResources } : {}),
  };
  return tool;
}

function findClosestAlternative(tool, allTools) {
  const candidates = allTools
    .filter((other) => other.slug !== tool.slug)
    .map((other) => ({
      other,
      shared:
        other.categories.filter((c) => tool.categories.includes(c)).length * 3 +
        other.controlSurface.filter((c) => tool.controlSurface.includes(c)).length,
    }))
    .filter((x) => x.shared >= 3)
    .sort((a, b) => b.shared - a.shared || evidenceScore(b.other) - evidenceScore(a.other));
  return candidates[0]?.other ?? null;
}

function syncFromLocal(repo) {
  const rawTools = JSON.parse(fs.readFileSync(repo.toolsPath, "utf8"));
  const hubsTs = fs.readFileSync(repo.hubsPath, "utf8");
  const catalogTs = fs.readFileSync(repo.catalogPath, "utf8");

  const tools = rawTools
    .map(sanitizeTool)
    .sort((a, b) => evidenceScore(b) - evidenceScore(a) || a.name.localeCompare(b.name));

  const bySlug = new Map(tools.map((t) => [t.slug, t]));
  const rawHubs = extractHubs(hubsTs);
  const hubs = rawHubs.map((hub) => ({
    slug: hub.slug,
    title: hub.title,
    titleZh: hub.titleZh,
    keyword: hub.keyword,
    intro: hub.intro,
    toolCount: tools.filter((t) => t.categories.includes(hub.slug)).length,
    url: `${BASE_URL}/category/${hub.slug}`,
  }));

  const pairSeeds = extractPairSeeds(catalogTs, repo.dir);
  const curatedPairs = pairSeeds
    .filter((p) => bySlug.has(p.a) && bySlug.has(p.b))
    .map((p) => ({
      a: p.a,
      b: p.b,
      slug: `${p.a}-vs-${p.b}`,
      url: `${BASE_URL}/compare/${p.a}-vs-${p.b}`,
      curated: true,
    }));

  const comparePairs = [...curatedPairs];
  const paired = new Set(curatedPairs.flatMap((p) => [p.a, p.b]));
  for (const tool of [...tools].sort((a, b) => a.slug.localeCompare(b.slug))) {
    if (paired.has(tool.slug)) continue;
    const other = findClosestAlternative(tool, tools);
    if (!other) continue;
    comparePairs.push({
      a: tool.slug,
      b: other.slug,
      slug: `${tool.slug}-vs-${other.slug}`,
      url: `${BASE_URL}/compare/${tool.slug}-vs-${other.slug}`,
      curated: false,
    });
    paired.add(tool.slug);
    paired.add(other.slug);
  }

  const catalog = {
    source: BASE_URL,
    syncedFrom: "local-framestack-repo",
    syncedAt: new Date().toISOString().slice(0, 10),
    stats: {
      tools: tools.length,
      hubs: hubs.length,
      curatedPairs: curatedPairs.length,
      comparePairs: comparePairs.length,
    },
    hubs,
    curatedPairs,
    comparePairs,
    tools,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(catalog, null, 2) + "\n", "utf8");
  return catalog;
}

async function fetchWithRetry(url, options, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetch(url, options);
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  throw lastErr;
}

async function syncFromRemoteSitemap() {
  const sitemapUrl = `${BASE_URL}/sitemap.xml`;
  const res = await fetchWithRetry(sitemapUrl, {
    headers: { "User-Agent": "framestack-mcp-sync/0.1.0" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${sitemapUrl}: HTTP ${res.status}`);
  }
  const xml = await res.text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());

  const toolSlugs = new Set();
  const hubSlugs = new Set();
  const compareSlugs = new Set();

  for (const loc of locs) {
    try {
      const u = new URL(loc);
      const mTool = u.pathname.match(/^\/tools\/([^/]+)$/);
      if (mTool) toolSlugs.add(mTool[1]);
      const mCat = u.pathname.match(/^\/category\/([^/]+)$/);
      if (mCat) hubSlugs.add(mCat[1]);
      const mCmp = u.pathname.match(/^\/compare\/([^/]+)$/);
      if (mCmp) compareSlugs.add(mCmp[1]);
    } catch {
      // ignore malformed URL
    }
  }

  const existing = fs.existsSync(OUTPUT_PATH)
    ? JSON.parse(fs.readFileSync(OUTPUT_PATH, "utf8"))
    : { hubs: [], curatedPairs: [], comparePairs: [], tools: [] };

  const existingToolMap = new Map((existing.tools ?? []).map((t) => [t.slug, t]));
  const missingInSnapshot = [...toolSlugs].filter((slug) => !existingToolMap.has(slug));

  const updated = {
    ...existing,
    source: BASE_URL,
    syncedFrom: sitemapUrl,
    syncedAt: new Date().toISOString().slice(0, 10),
    remoteSitemapStats: {
      totalUrls: locs.length,
      toolCount: toolSlugs.size,
      categoryCount: hubSlugs.size,
      compareCount: compareSlugs.size,
      newSlugsNotInLocalSnapshot: missingInSnapshot,
    },
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(updated, null, 2) + "\n", "utf8");
  return updated;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const localRepo = args.remote ? null : findLocalRepo(args.source);

  if (localRepo) {
    const catalog = syncFromLocal(localRepo);
    console.log(
      `Synced ${catalog.stats.tools} tools, ${catalog.stats.hubs} hubs, ${catalog.stats.curatedPairs} curated pairs (${catalog.stats.comparePairs} total pairs) from ${localRepo.dir}`
    );
    return;
  }

  const catalog = await syncFromRemoteSitemap();
  console.log(
    `Refreshed snapshot metadata from ${BASE_URL}/sitemap.xml (${catalog.remoteSitemapStats.toolCount} tools, ${catalog.remoteSitemapStats.categoryCount} hubs, ${catalog.remoteSitemapStats.newSlugsNotInLocalSnapshot.length} new slugs)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

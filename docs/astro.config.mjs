// @ts-check
import { defineConfig } from "astro/config";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { unified } from "@astrojs/markdown-remark";
import starlight from "@astrojs/starlight";
import mermaid from "astro-mermaid";
import starlightSidebarTopics from "starlight-sidebar-topics";
import remarkValidateMdxComponents from "./scripts/remark-validate-mdx-components.mjs";

// `BASE_URL` is an Astro built-in. Discard an unrelated host-level value
// before Astro loads its environment so configured deployment bases still win.
delete process.env.BASE_URL;

// Each package gets its own topic — the sidebar swaps based on which
// package the reader is currently inside. Topic items default to
// `Overview` only for packages whose content isn't ported yet; once a
// package has a full Diátaxis tree the items array expands to the five
// canonical sections per the blueprint.

/** @typedef {{ label: string, pages: string[] }} PageGroup */
/** @typedef {{ label: string, dir: string, collapsed?: boolean, groups?: PageGroup[] }} Section */
/** @typedef {{ label: string, slug: string, sections?: Section[] }} PackageTopicSpec */
/** @typedef {{ label: string, link?: string, collapsed?: boolean, items?: unknown[] }} TopicItem */

const docsRoot = fileURLToPath(new URL("./src/content/docs/", import.meta.url));

/**
 * Sub-groups for a long section. `pages` name page files without extension or
 * numeric prefix (`01-routing.mdx` is `routing`). A page that no group lists
 * (a newly added one) is still shown, as a plain link after the groups, so
 * adding a page never needs a config change; list it in a group to place it.
 */
function groupedSectionItems(
  /** @type {string} */ version,
  /** @type {string} */ slug,
  /** @type {Section} */ section,
) {
  const relative = `v/${version}/${slug}/${section.dir}`;
  const files = readdirSync(new URL(relative, `file://${docsRoot}`))
    .filter((file) => /\.mdx?$/.test(file))
    .sort();
  /** @type {Map<string, string>} page key -> sidebar slug */ const slugs = new Map();

  for (const file of files) {
    const base = file.replace(/\.mdx?$/, "");
    const front = readFileSync(new URL(`${relative}/${file}`, `file://${docsRoot}`), "utf8");
    const declared = front.match(/^slug:\s*(\S+)\s*$/m)?.[1];
    slugs.set(base.replace(/^\d+-/, ""), declared ?? `${relative}/${base}`);
  }

  const placed = new Set();
  const groups = (section.groups ?? []).map((group) => ({
    label: group.label,
    collapsed: true,
    items: group.pages.flatMap((page) => {
      const target = slugs.get(page);
      if (!target)
        throw new Error(`Sidebar group "${group.label}": no page "${page}" in ${relative}`);
      placed.add(page);
      return [{ slug: target }];
    }),
  }));
  const rest = [...slugs]
    .filter(([page]) => !placed.has(page))
    .map(([, target]) => ({ slug: target }));

  return [...groups, ...rest];
}

function pkgTopic(
  /** @type {PackageTopicSpec} */ { label, slug, sections = [] },
  /** @type {string} */ version,
) {
  /** @type {TopicItem[]} */ const items = [{ label: "Overview", link: `/v/${version}/${slug}/` }];

  for (const section of sections) {
    items.push({
      label: section.label,
      collapsed: section.collapsed ?? false,
      items: section.groups
        ? groupedSectionItems(version, slug, section)
        : [{ autogenerate: { directory: `v/${version}/${slug}/${section.dir}` } }],
      // Frozen versions keep the flat list: their page set differs from latest.
      ...(section.groups
        ? { frozenItems: [{ autogenerate: { directory: `v/${version}/${slug}/${section.dir}` } }] }
        : {}),
    });
  }

  return {
    label,
    link: `/v/${version}/${slug}/`,
    items,
  };
}

// Diátaxis-style section list for "narrow" packages (Seal, Herald, FS,
// Context, etc.) per the blueprint.
const fullSections = [
  { label: "Getting Started", dir: "getting-started", collapsed: false },
  { label: "Essentials", dir: "essentials", collapsed: true },
  { label: "Guides", dir: "guides", collapsed: true },
  { label: "Recipes", dir: "recipes", collapsed: true },
  { label: "Reference", dir: "reference", collapsed: true },
];

// Grimoire (experimental): an overview plus one guide per area, ordered by
// the number prefix of each file in grimoire/guides.
const grimoireSections = [{ label: "Guides", dir: "guides", collapsed: false }];

// Sitemap is small enough (one connector, one config, one page export) that
// Guides/Recipes would sit empty — Essentials + Reference cover it.
const sitemapSections = [
  { label: "Essentials", dir: "essentials", collapsed: false },
  { label: "Reference", dir: "reference", collapsed: true },
];

// Domain section list for "broad" packages (Core, Cascade, AI):
// `Getting Started / Architecture Concepts / The Basics / Digging Deeper / …`.
const coreSections = [
  { label: "Getting Started", dir: "getting-started", collapsed: false },
  { label: "Architecture Concepts", dir: "architecture-concepts", collapsed: true },
  { label: "The Basics", dir: "the-basics", collapsed: false },
  {
    label: "Digging Deeper",
    dir: "digging-deeper",
    collapsed: true,
    groups: [
      {
        label: "Security and hardening",
        pages: [
          "security",
          "secrets",
          "encryption",
          "production-hardening-checklist",
          "health-checks",
        ],
      },
      {
        label: "Application runtime",
        pages: [
          "multiple-servers",
          "module-singletons",
          "capabilities",
          "supported-runtimes",
          "known-limitations",
          "build-budgets",
          "deployment",
        ],
      },
      {
        label: "Logging and diagnostics",
        pages: ["logging", "request-log", "request-tracing", "error-handling", "benchmark"],
      },
      {
        label: "Data and files",
        pages: ["cache", "storage", "file-uploads", "image-processing", "seeding"],
      },
      {
        label: "Events and background work",
        pages: ["events", "socket", "mail", "background-work", "retry"],
      },
    ],
  },
  {
    label: "CLI",
    dir: "cli",
    collapsed: true,
    groups: [
      {
        label: "Everyday commands",
        pages: ["cli-commands", "generators", "web-generators", "routes", "logs", "pm2"],
      },
      {
        label: "Checks and diagnosis",
        pages: [
          "check",
          "doctor",
          "inspect",
          "trace",
          "file-health-checks",
          "error-codes",
          "issue",
          "board",
        ],
      },
      {
        label: "Upgrades and releases",
        pages: ["upgrade", "release", "release-notes", "toolchain"],
      },
      {
        label: "Integrations and extending",
        pages: ["mcp", "ai", "agents-md", "openapi", "custom-cli-command", "custom-connector"],
      },
    ],
  },
  { label: "Testing", dir: "testing", collapsed: true },
  { label: "Recipes", dir: "recipes", collapsed: true },
];

const cascadeSections = [
  { label: "Getting Started", dir: "getting-started", collapsed: false },
  { label: "Architecture Concepts", dir: "architecture-concepts", collapsed: true },
  { label: "The Basics", dir: "the-basics", collapsed: false },
  { label: "Digging Deeper", dir: "digging-deeper", collapsed: true },
  { label: "CLI", dir: "cli", collapsed: true },
  { label: "Recipes", dir: "recipes", collapsed: true },
  { label: "Reference", dir: "reference", collapsed: true },
];

const webSections = [
  { label: "Getting Started", dir: "getting-started", collapsed: false },
  {
    label: "Essentials",
    dir: "essentials",
    collapsed: false,
    groups: [
      {
        label: "Pages and routing",
        pages: [
          "routing",
          "layouts-and-special-pages",
          "page-setup-files",
          "loaders-and-metadata",
          "client-navigation",
        ],
      },
      {
        label: "Rendering",
        pages: [
          "client-server-boundaries",
          "client-only",
          "streaming-and-defer",
          "crawler-mode",
          "hydration",
        ],
      },
      {
        label: "Interaction and state",
        pages: ["form-submission", "page-actions", "sessions", "localization", "live-page-data"],
      },
      {
        label: "Performance and assets",
        pages: ["page-caching", "web-vitals", "images", "fonts", "scroll-restoration"],
      },
    ],
  },
  { label: "Guides", dir: "guides", collapsed: true },
];

// AI uses domain sections instead of the Basics/Deeper
// split — the package outgrew it (restructured 2026-07-04, see
// scripts/restructure-ai-docs.mjs; old URLs live on via `redirects`
// below). Each dir autogenerates one sidebar group; page order within a
// group comes from `sidebar.order` frontmatter. Providers are appended
// as a subgroup separately in the topic config below. Best Practices
// and Recipes are both hand-placed as a pair near the end (before
// Reference): Best Practices is an autogenerated directory section (a
// flat list of pillar pages — every page under v/latest/ai/best-practices/
// is picked up automatically), while Recipes is hand-curated (see
// aiRecipesGroup below) so its many pages can split into logical
// task-based subgroups instead of one long flat list. The splice that
// pairs them lives in the AI topic config.
const aiSections = [
  { label: "Getting Started", dir: "getting-started", collapsed: false },
  { label: "Architecture Concepts", dir: "architecture-concepts", collapsed: true },
  { label: "Agents", dir: "agents", collapsed: false },
  { label: "Tools & Capabilities", dir: "tools", collapsed: true },
  // @warlock.js/ai-cli is new in 5.31, so the frozen v4 sidebar leaves it out.
  { label: "CLI Agents", dir: "cli-agents", collapsed: true, latestOnly: true },
  { label: "Orchestration", dir: "orchestration", collapsed: true },
  { label: "Prompts", dir: "prompts", collapsed: true },
  { label: "RAG & Knowledge", dir: "rag", collapsed: true },
  { label: "Modalities", dir: "modalities", collapsed: true },
  { label: "Reliability & Safety", dir: "reliability", collapsed: true },
  { label: "Testing & Evaluation", dir: "testing", collapsed: true },
  { label: "Observability", dir: "observability", collapsed: true },
  { label: "Reference", dir: "reference", collapsed: true },
];

// Moved documentation routes keep redirects. This includes the former global
// upgrade-guide route and the 2026-07-04 AI IA restructure (the-basics and
// digging-deeper retired into domain sections, two how-tos pulled out of
// best-practices, log-ai-calls re-homed into observability). Static output
// emits a meta-refresh page per entry.
const docsRedirects = {
  "/v/latest/upgrade-to-v5": "/v/latest/core/upgrade-to-v5",
  // the-basics (14)
  "/v/latest/ai/the-basics/run-agent": "/v/latest/ai/agents/run-agent",
  "/v/latest/ai/the-basics/stream-structured-output":
    "/v/latest/ai/agents/stream-structured-output",
  "/v/latest/ai/the-basics/spawn-sub-agent": "/v/latest/ai/agents/spawn-sub-agent",
  "/v/latest/ai/the-basics/define-tools": "/v/latest/ai/tools/define-tools",
  "/v/latest/ai/the-basics/use-ai-tools": "/v/latest/ai/tools/use-ai-tools",
  "/v/latest/ai/the-basics/write-system-prompts": "/v/latest/ai/prompts/write-system-prompts",
  "/v/latest/ai/the-basics/prompt-registry": "/v/latest/ai/prompts/prompt-registry",
  "/v/latest/ai/the-basics/refine-prompts": "/v/latest/ai/prompts/refine-prompts",
  "/v/latest/ai/the-basics/run-rag": "/v/latest/ai/rag/run-rag",
  "/v/latest/ai/the-basics/hybrid-retrieval": "/v/latest/ai/rag/hybrid-retrieval",
  "/v/latest/ai/the-basics/embed-text": "/v/latest/ai/rag/embed-text",
  "/v/latest/ai/the-basics/generate-images": "/v/latest/ai/modalities/generate-images",
  "/v/latest/ai/the-basics/generate-speech": "/v/latest/ai/modalities/generate-speech",
  "/v/latest/ai/the-basics/transcribe-audio": "/v/latest/ai/modalities/transcribe-audio",
  // digging-deeper (20)
  "/v/latest/ai/digging-deeper/run-workflow": "/v/latest/ai/orchestration/run-workflow",
  "/v/latest/ai/digging-deeper/run-supervisor": "/v/latest/ai/orchestration/run-supervisor",
  "/v/latest/ai/digging-deeper/run-team": "/v/latest/ai/orchestration/run-team",
  "/v/latest/ai/digging-deeper/run-orchestrator": "/v/latest/ai/orchestration/run-orchestrator",
  "/v/latest/ai/digging-deeper/control-reasoning": "/v/latest/ai/agents/control-reasoning",
  "/v/latest/ai/digging-deeper/serve-over-sse": "/v/latest/ai/agents/serve-over-sse",
  "/v/latest/ai/digging-deeper/connect-mcp": "/v/latest/ai/tools/connect-mcp",
  "/v/latest/ai/digging-deeper/use-workspace": "/v/latest/ai/tools/use-workspace",
  "/v/latest/ai/digging-deeper/runtime-skills": "/v/latest/ai/tools/runtime-skills",
  "/v/latest/ai/digging-deeper/rag-loaders-and-stores": "/v/latest/ai/rag/rag-loaders-and-stores",
  "/v/latest/ai/digging-deeper/realtime-and-video": "/v/latest/ai/modalities/realtime-and-video",
  "/v/latest/ai/digging-deeper/handle-errors": "/v/latest/ai/reliability/handle-errors",
  "/v/latest/ai/digging-deeper/durable-execution": "/v/latest/ai/reliability/durable-execution",
  "/v/latest/ai/digging-deeper/persist-ai-data": "/v/latest/ai/reliability/persist-ai-data",
  "/v/latest/ai/digging-deeper/attach-middleware": "/v/latest/ai/reliability/attach-middleware",
  "/v/latest/ai/digging-deeper/guardrails": "/v/latest/ai/reliability/guardrails",
  "/v/latest/ai/digging-deeper/human-in-the-loop": "/v/latest/ai/reliability/human-in-the-loop",
  "/v/latest/ai/digging-deeper/outbound-policy": "/v/latest/ai/reliability/outbound-policy",
  "/v/latest/ai/digging-deeper/redact-secrets": "/v/latest/ai/reliability/redact-secrets",
  "/v/latest/ai/digging-deeper/log-ai-calls": "/v/latest/ai/observability/log-ai-calls",
  // best-practices (2)
  "/v/latest/ai/best-practices/evaluation-and-datasets":
    "/v/latest/ai/testing/evaluation-and-datasets",
  "/v/latest/ai/best-practices/record-replay-testing": "/v/latest/ai/testing/record-replay-testing",
};

// Best Practices — opinionated, pillar-per-page guidance ("what should a
// senior dev do, and why"). Sits right before the Recipes group so the two
// task-oriented sections live together. Autogenerated from the directory so
// every page under v/latest/ai/best-practices/ is reachable automatically.
const aiBestPracticesGroup = {
  label: "Best Practices",
  collapsed: true,
  items: [{ autogenerate: { directory: "v/latest/ai/best-practices" } }],
};

// AI Recipes — hand-curated, grouped by task area. Each entry points to a
// real page under v/latest/ai/recipes/<file>/. Labels mirror each page's
// own sidebar label; order within a group is curated (easiest first).
function recipe(/** @type {string} */ label, /** @type {string} */ name) {
  return { label, slug: `v/latest/ai/recipes/${name}` };
}

const aiRecipesGroup = {
  label: "Recipes",
  collapsed: true,
  items: [
    {
      label: "Agents and Tools",
      collapsed: false,
      items: [
        recipe("Basic agent", "basic-agent"),
        recipe("Tool-calling agent", "tool-calling-agent"),
        recipe("Multi-tool research agent", "agent-multi-tool-research-agent"),
        recipe("Extract structured data", "agent-extract-structured-data"),
        recipe("Vision document extraction", "agent-vision-document-extraction"),
        recipe("Silent tools", "silent-tools"),
        recipe("Tools that emit UI artifacts", "agent-silent-tools-ui"),
        recipe("Streaming tool guard", "streaming-tool-guard"),
        recipe("RAG with cache similarity", "rag-with-cache-similarity"),
      ],
    },
    {
      label: "Workflows",
      collapsed: true,
      items: [
        recipe("Content pipeline", "workflow-content-pipeline"),
        recipe("Resumable import job", "workflow-resumable-import-job"),
        recipe("Retry and cancellation", "workflow-with-retry-cancel"),
      ],
    },
    {
      label: "Supervisors",
      collapsed: true,
      items: [
        recipe("Support triage supervisor", "supervisor-support-triage"),
        recipe("Classifier fast-path triage", "supervisor-classifier-fast-path"),
        recipe("Review-panel supervisor", "supervisor-review-panel"),
      ],
    },
    {
      label: "Orchestrator",
      collapsed: true,
      items: [
        recipe("Stateful support bot", "orchestrator-stateful-support-bot"),
        recipe("Production stores", "orchestrator-production-stores"),
        recipe("Orchestrator as a tool", "orchestrator-as-tool"),
      ],
    },
    {
      label: "Planner",
      collapsed: true,
      items: [
        recipe("Autonomous task runner", "planner-autonomous-task-runner"),
        recipe("Research with sub-agents", "planner-research-with-sub-agents"),
      ],
    },
    {
      label: "Memory",
      collapsed: true,
      items: [
        recipe("Assistant with memory", "memory-assistant-with-memory"),
        recipe("Semantic recall", "memory-semantic-recall"),
      ],
    },
    {
      label: "Cost and Resilience",
      collapsed: true,
      items: [
        { ...recipe("Measure call tokens and cost", "measure-call"), latestOnly: true },
        recipe("Cost tracking", "cost-tracking"),
        recipe("Cost per tenant", "cost-aggregate-per-tenant"),
        recipe("Budgets and SLOs", "cost-budgets-and-slo"),
        recipe("Provider fallback", "cost-provider-fallback"),
      ],
    },
    {
      label: "DX and Testing",
      collapsed: true,
      items: [
        recipe("Batch-classify a dataset", "dx-batch-classify-dataset"),
        recipe("Eval in CI", "dx-eval-in-ci"),
        recipe("Self-consistency voting", "dx-self-consistency-voting"),
        recipe("Deterministic supervisor tests", "dx-deterministic-supervisor-tests"),
      ],
    },
    {
      label: "Observability",
      collapsed: true,
      items: [
        recipe("Wire Panoptic", "observability-wire-panoptic"),
        recipe("Export to OTel and Langfuse", "observability-export-otel-langfuse"),
        recipe("Trace cost dashboard", "observability-trace-cost-dashboard"),
        recipe("Evaluate a system prompt", "observability-evaluate-system-prompt"),
      ],
    },
  ],
};

// Diátaxis variant for context (no recipes — the surface is too small
// for a clean recipe to survive the dedupe).
const contextSections = fullSections.filter((s) => s.dir !== "recipes");

// Cache uses a hand-curated learning-path sidebar (easy → advanced) instead
// of autogenerated Diátaxis sections. Page slugs are flattened to
// /v/latest/cache/<file>/ (see each page's `slug:` frontmatter), so groups
// can mix pages from any physical folder without moving files. Order here IS
// the order in the sidebar.
function cacheItem(/** @type {string} */ label, /** @type {string} */ name) {
  const slug = name ? `v/latest/cache/${name}` : "v/latest/cache";
  return { label, slug };
}

const cacheTopic = {
  label: "Cache",
  link: "/v/latest/cache/",
  items: [
    { label: "Overview", link: "/v/latest/cache/" },
    {
      label: "Getting Started",
      collapsed: false,
      items: [
        cacheItem("Introduction", ""),
        cacheItem("Quick Start", "quick-start"),
        cacheItem("Configuration", "configurations"),
      ],
    },
    {
      label: "Everyday Caching",
      collapsed: false,
      items: [
        cacheItem("Cache Manager", "cache-manager"),
        cacheItem("Set Options", "set-options"),
        cacheItem("Tags", "tags"),
        cacheItem("Namespaces", "namespaces"),
        cacheItem("Best Practices", "best-practices"),
      ],
    },
    {
      label: "Caching Patterns",
      collapsed: true,
      items: [
        cacheItem("cached()", "cached"),
        cacheItem("Distributed Locks", "lock"),
        cacheItem("Stale-While-Revalidate", "swr"),
        cacheItem("Update & Merge", "update-merge"),
        cacheItem("Lists", "lists"),
        cacheItem("Atomic Operations", "atomic-operations"),
        cacheItem("Bulk Operations", "bulk-operations"),
        cacheItem("Stampede Prevention", "stampede-prevention"),
        cacheItem("Similarity Retrieval", "similarity"),
        { ...cacheItem("Sliding Expiry (extend)", "extend"), latestOnly: true },
        { ...cacheItem("Idempotent Calls", "idempotent"), latestOnly: true },
        { ...cacheItem("Probabilistic Structures", "structures"), latestOnly: true },
      ],
    },
    {
      label: "Recipes",
      collapsed: true,
      items: [
        cacheItem("Per-User / Multi-Tenant", "multi-tenant-cache"),
        cacheItem("Recent-Activity Feed", "recent-activity-feed"),
        cacheItem("Caching an External API", "cached-api"),
        cacheItem("Rate Limiting", "rate-limiting"),
        cacheItem("Distributed Job Guard", "job-guard"),
        cacheItem("Semantic LLM Cache", "semantic-llm-cache"),
      ],
    },
    {
      label: "Cache Drivers",
      collapsed: true,
      items: [
        cacheItem("Choosing a Driver", "choosing-a-driver"),
        cacheItem("Memory", "memory"),
        cacheItem("Memory Extended", "memory-extended"),
        cacheItem("LRU Memory", "lru-memory"),
        cacheItem("File", "file"),
        cacheItem("Redis", "redis"),
        cacheItem("Postgres", "pg"),
        cacheItem("Null", "null"),
        cacheItem("Make Your Own Driver", "make-your-own-cache-driver"),
      ],
    },
    {
      label: "Observability & Testing",
      collapsed: true,
      items: [
        cacheItem("Events", "events"),
        cacheItem("Metrics", "metrics"),
        cacheItem("Errors", "errors"),
        cacheItem("Testing", "testing"),
      ],
    },
    {
      label: "API Reference",
      collapsed: true,
      items: [
        cacheItem("Cache Driver Interface", "cache-driver-interface"),
        cacheItem("Base Cache Driver", "base-cache-driver"),
        cacheItem("Utilities", "utils"),
        cacheItem("Comparison", "comparison"),
      ],
    },
  ],
};

const topics = [
  // Foundation
  pkgTopic({ label: "Core", slug: "core", sections: coreSections }, "latest"),
  pkgTopic({ label: "Web", slug: "web", sections: webSections }, "latest"),
  pkgTopic({ label: "Create Warlock", slug: "create-warlock" }, "latest"),
  pkgTopic({ label: "Seal", slug: "seal", sections: fullSections }, "latest"),
  // Logger uses a custom 4-section structure (Getting Started · Channels ·
  // Advanced · API Reference) instead of the generic Diátaxis sections —
  // see domains/logger/plans for the full rationale.
  {
    label: "Logger",
    link: "/v/latest/logger/",
    items: [
      {
        label: "Getting Started",
        collapsed: false,
        items: [
          // Overview lives at the package root (logger/index.mdx) so external
          // links like /v/latest/logger/ keep working — surface it here as the
          // first Getting Started item instead of duplicating as a top-level
          // sidebar entry.
          { label: "Overview", link: "/v/latest/logger/" },
          { autogenerate: { directory: "v/latest/logger/getting-started" } },
        ],
      },
      {
        label: "Channels",
        collapsed: false,
        items: [{ autogenerate: { directory: "v/latest/logger/channels" } }],
      },
      {
        label: "Advanced",
        collapsed: true,
        items: [{ autogenerate: { directory: "v/latest/logger/advanced" } }],
      },
      {
        label: "Recipes",
        collapsed: true,
        items: [{ autogenerate: { directory: "v/latest/logger/recipes" } }],
      },
      {
        label: "API Reference",
        collapsed: true,
        items: [{ autogenerate: { directory: "v/latest/logger/reference" } }],
      },
    ],
  },
  pkgTopic({ label: "Context", slug: "context", sections: contextSections }, "latest"),
  pkgTopic({ label: "File System", slug: "fs", sections: fullSections }, "latest"),
  pkgTopic({ label: "Sitemap", slug: "sitemap", sections: sitemapSections }, "latest"),
  // Devtools is one page (install, panels, safety): overview only.
  pkgTopic({ label: "Devtools", slug: "devtools" }, "latest"),
  pkgTopic({ label: "Process", slug: "process" }, "latest"),
  pkgTopic({ label: "Grimoire", slug: "grimoire", sections: grimoireSections }, "latest"),

  // Data
  pkgTopic({ label: "Cascade", slug: "cascade", sections: cascadeSections }, "latest"),
  cacheTopic,

  // Lifecycle
  pkgTopic({ label: "Auth", slug: "auth", sections: fullSections }, "latest"),
  pkgTopic({ label: "Access", slug: "access", sections: fullSections }, "latest"),
  pkgTopic({ label: "Scheduler", slug: "scheduler", sections: fullSections }, "latest"),
  pkgTopic({ label: "Queue", slug: "queue", sections: fullSections }, "latest"),
  pkgTopic({ label: "Herald", slug: "herald", sections: fullSections }, "latest"),
  pkgTopic({ label: "Notifications", slug: "notifications", sections: fullSections }, "latest"),

  // AI uses domain sections + a Providers subgroup with the adapter
  // pages nested in. Custom items array (not via pkgTopic) so we can
  // append Providers after the autogenerate sections.
  {
    label: "AI",
    link: "/v/latest/ai/",
    items: [
      { label: "Overview", link: "/v/latest/ai/" },
      // Getting Started → Architecture Concepts → Agents → Tools &
      // Capabilities → Orchestration → Prompts → RAG & Knowledge →
      // Modalities → Reliability & Safety → Testing & Evaluation →
      // Observability (all autogenerated), then the Best Practices
      // group and the hand-curated Recipes group as a pair, then
      // Reference. Both are spliced in before Reference to preserve the
      // original section order.
      ...aiSections
        .map((s) => ({
          latestOnly: s.latestOnly,
          label: s.label,
          collapsed: s.collapsed,
          items: [{ autogenerate: { directory: `v/latest/ai/${s.dir}` } }],
        }))
        .flatMap((section) =>
          section.label === "Reference"
            ? [aiBestPracticesGroup, aiRecipesGroup, section]
            : [section],
        ),
      {
        label: "Providers",
        collapsed: true,
        items: [
          { label: "OpenAI", slug: "v/latest/ai/providers/openai" },
          {
            label: "OpenAI-compatible search",
            slug: "v/latest/ai/providers/openai-compatible",
            latestOnly: true,
          },
          { label: "Anthropic", slug: "v/latest/ai/providers/anthropic" },
          { label: "Bedrock", slug: "v/latest/ai/providers/bedrock" },
          { label: "Google", slug: "v/latest/ai/providers/google" },
          { label: "Ollama", slug: "v/latest/ai/providers/ollama" },
          { label: "Mistral", slug: "v/latest/ai/providers/mistral" },
          { label: "Groq", slug: "v/latest/ai/providers/groq" },
          { label: "DeepSeek", slug: "v/latest/ai/providers/deepseek" },
          { label: "xAI (Grok)", slug: "v/latest/ai/providers/xai" },
        ],
      },
    ],
  },
];

function buildTopics(/** @type {string} */ version) {
  // Hand-curated topics above retain their exact latest shape. Clone and
  // retarget every path only when building a frozen version's sidebar.
  const topicsForVersion =
    version === "latest" ? topics : topics.filter((topic) => topic.link !== "/v/latest/web/");
  const versionedTopics =
    version === "latest"
      ? topicsForVersion
      : JSON.parse(JSON.stringify(topicsForVersion).replaceAll("v/latest", `v/${version}`));

  /** Drop groups that exist only in the latest docs, and the marker itself. */
  /** @type {(items: unknown[]) => unknown[]} */
  const withoutLatestOnly = (items) =>
    items
      .filter(
        (item) =>
          version === "latest" ||
          !(item && typeof item === "object" && "latestOnly" in item && item.latestOnly),
      )
      .map((item) => {
        if (item && typeof item === "object" && "latestOnly" in item) {
          const { latestOnly: _latestOnly, ...rest } = item;
          return rest;
        }
        // Nested groups (e.g. a provider page added after a version froze).
        if (item && typeof item === "object" && "items" in item && Array.isArray(item.items)) {
          return { ...item, items: withoutLatestOnly(item.items) };
        }
        return item;
      });

  /**
   * Every group starts collapsed. Starlight opens a group on its own when it
   * holds the current page, so only the reader's current group is expanded.
   * @type {(items: unknown[]) => unknown[]}
   */
  const collapsedExceptCurrent = (items) =>
    items.map((item) => {
      if (item && typeof item === "object" && "items" in item && Array.isArray(item.items)) {
        const { frozenItems, ...group } =
          /** @type {{ frozenItems?: unknown[], items: unknown[] }} */ (item);
        const children = version === "latest" || !frozenItems ? group.items : frozenItems;
        return { ...group, collapsed: true, items: collapsedExceptCurrent(children) };
      }
      return item;
    });

  return versionedTopics.map(
    (/** @type {{ link: string, label: string, items: unknown[] }} */ topic) => ({
      ...topic,
      items: collapsedExceptCurrent(
        version === "latest" && topic.label === "Core"
          ? [
              topic.items[0],
              { label: "Upgrade to v5", link: "/v/latest/core/upgrade-to-v5/" },
              ...topic.items.slice(1),
            ]
          : withoutLatestOnly(topic.items),
      ),
      id: `${version}-${topic.link.split("/").filter(Boolean).at(-1)}`,
    }),
  );
}

// Global pages that don't belong to any package topic (landing, packages
// grid, skills explainer, 404). They render with no sidebar — fine for
// landing-style pages.
const excludedFromTopics = ["/", "/index", "/packages", "/skills", "/changelog", "/404"];
const sidebarTopics = [...buildTopics("latest"), ...buildTopics("v4")];
const sidebarTopicRoutes = Object.fromEntries(
  sidebarTopics.map((topic) => [topic.id, [`${topic.link}**`]]),
);

// https://astro.build/config
export default defineConfig({
  site: "https://warlockjs.dev",
  redirects: docsRedirects,
  markdown: {
    // Astro 7 renders Markdown and MDX with Sätteri by default; the docs keep the
    // unified (remark) processor because the validation plugin below is a remark
    // plugin. GFM (tables, strikethrough, task lists) is on by default there, so the
    // explicit `markdown.gfm` of Astro 6 is gone.
    // scripts/check-mdx-gfm.mjs fails the build if MDX tables stop rendering.
    processor: unified({ remarkPlugins: [remarkValidateMdxComponents] }),
  },
  integrations: [
    // mermaid must run BEFORE starlight per astro-mermaid's docs.
    // themeVariables are layered on top of autoTheme's default/dark base
    // — pick values that look right under our warlock yellow palette.
    mermaid({
      autoTheme: true,
      mermaidConfig: {
        themeVariables: {
          // Node fills + borders
          primaryColor: "#161b29",
          primaryBorderColor: "#f5b800",
          primaryTextColor: "#e2e8f0",
          secondaryColor: "#1c2030",
          tertiaryColor: "#1c2030",
          // Edges + labels
          lineColor: "#94a3b8",
          edgeLabelBackground: "#0f1422",
          labelBackground: "#0f1422",
          // Background + main fills
          background: "transparent",
          mainBkg: "#161b29",
          // Cluster (subgraph) chrome
          clusterBkg: "rgba(245, 184, 0, 0.04)",
          clusterBorder: "#3a4256",
          // Notes
          noteBkgColor: "#1c2030",
          noteTextColor: "#e2e8f0",
          noteBorderColor: "#f5b800",
          // Activation bars (sequence)
          activationBkgColor: "#f5b800",
          activationBorderColor: "#f5b800",
          // Actor (sequence)
          actorBkg: "#161b29",
          actorBorder: "#f5b800",
          actorTextColor: "#e2e8f0",
          actorLineColor: "#3a4256",
          // Sequence message colors
          signalColor: "#e2e8f0",
          signalTextColor: "#e2e8f0",
          // State diagram
          fillType0: "#161b29",
          fillType1: "#1c2030",
          fillType2: "#252b3d",
        },
        flowchart: {
          curve: "basis",
          padding: 14,
          htmlLabels: true,
        },
        sequence: {
          actorMargin: 50,
          messageMargin: 40,
          mirrorActors: false,
        },
      },
    }),
    starlight({
      title: "Warlock.js",
      description: "AI-native TypeScript framework for backend, real-time, and AI operations.",
      head: [
        {
          tag: "meta",
          attrs: {
            name: "google-site-verification",
            content: "ARcACUyhaNj7uvsLp5qhjGhzWvOQMqX9ZGxS8wpHT0I",
          },
        },
        // Open Graph / Twitter social-card image (link previews in
        // WhatsApp, Slack, Telegram, X, …). og:title/description/url are
        // emitted per-page by Starlight; only the image needs adding.
        { tag: "meta", attrs: { property: "og:type", content: "website" } },
        {
          tag: "meta",
          attrs: { property: "og:image", content: "https://warlockjs.dev/og.png" },
        },
        { tag: "meta", attrs: { property: "og:image:width", content: "1200" } },
        { tag: "meta", attrs: { property: "og:image:height", content: "630" } },
        {
          tag: "meta",
          attrs: {
            property: "og:image:alt",
            content: "Warlock.js — AI-native TypeScript framework",
          },
        },
        { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" } },
        {
          tag: "meta",
          attrs: { name: "twitter:image", content: "https://warlockjs.dev/og.png" },
        },
      ],
      components: {
        // Full chrome replacement — header, sidebar, footer all custom.
        Header: "./src/components/Header.astro",
        Sidebar: "./src/components/Sidebar.astro",
        Banner: "./src/components/Banner.astro",
        Footer: "./src/components/Footer.astro",
      },
      customCss: ["./src/styles/global.css"],
      routeMiddleware: "./src/route-middleware.ts",
      logo: {
        src: "./src/assets/logo.png",
        alt: "Warlock.js",
        replacesTitle: false,
      },
      favicon: "/favicon.png",
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/warlockjs/core",
        },
      ],
      editLink: {
        baseUrl: "https://github.com/warlockjs/core/edit/main/@warlock.js/docs/",
      },
      lastUpdated: true,
      pagination: true,
      plugins: [
        starlightSidebarTopics(sidebarTopics, {
          exclude: excludedFromTopics,
          topics: sidebarTopicRoutes,
        }),
      ],
    }),
  ],
});

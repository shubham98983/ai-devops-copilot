const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const root = path.resolve(__dirname, "../..");
const originalIds = [
  "health", "repo-form", "repo-url", "repo-submit", "repo-error", "repo-list", "repo-empty",
  "repo-details", "repo-meta", "empty-state", "chat-panel", "suggestions", "messages", "chat-form",
  "chat-input", "chat-submit", "search-panel", "search-form", "search-input", "search-language",
  "search-results", "pipeline-panel",
];

function createFixture() {
  const runs = [8, 7, 6].map((number) => ({
    run_id: 8800 + number, run_number: number, name: "CI", branch: "main", head_sha: "a79f2c1e",
    message: number === 7 ? "Validate repository changes" : "Update inventory service",
    status: "completed", conclusion: number === 7 ? "failure" : "success",
    created_at: new Date(Date.now() - (9 - number) * 3600000).toISOString(),
    html_url: "https://github.com/octo/commerce-api/actions/runs/" + (8800 + number),
    analyzed: number === 7, analysis_summary: "One inventory test failed.",
    jobs: [{ name: "Lint", status: "completed", conclusion: "success" },
      { name: "Tests", status: "completed", conclusion: number === 7 ? "failure" : "success" }],
  }));
  return {
    health: { llm_key_configured: true, llm_provider: "gemini", embedding_model: "bge-small-en-v1.5" },
    repos: [{ id: "octo__commerce-api", owner: "octo", name: "commerce-api", status: "ready",
      files: 48, chunks: 216, commit_sha: "a79f2c1e", updated_at: "2026-11-29 12:00" }],
    runs,
    summary: {
      branches: [], report_errors: [],
      latest_with_reports: {
        run_id: 8808, run_number: 8, branch: "main", run_label: "Run #8 on main", conclusion: "success",
        quality_score: 90, security: 95, coverage: 85, test_pass_percent: 100,
        parts: { security: 95, coverage: 85, tests: 100 },
        tests: { tests: 48, passed: 48, failed: 0 },
        findings_by_severity: { critical: 0, high: 1, medium: 2, low: 3 }, missing: [],
      },
      last_10_scores: [72, 76, 74, 83, 81, 87, 85, 90].map((score, index) => ({
        run_id: 8801 + index, score, created_at: "2026-11-29T12:00:00Z",
      })),
    },
    sources: [{ label: "app/inventory.py:1-18", found_by: ["exact", "vector"],
      snippet: "def is_low_stock(product):\n    return product.quantity <= product.reorder_level" }],
    analysis: { summary: "One inventory test failed.", category: "test_failure", confidence: "high",
      failing_step: "Tests", root_cause: "The boundary value excludes products at the reorder level.",
      files: [{ path: "app/inventory.py", line: 2, reason: "Check the boundary comparison." }],
      suggested_fix: "Use an inclusive comparison.\n\n```python\nreturn quantity <= reorder_level\n```",
      context_files: ["app/inventory.py:1-18"], context_may_be_stale: true },
  };
}

function installFetch(window, fixture, calls = []) {
  window.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || "GET", body: options.body });
    let body;
    if (url === "/health") body = fixture.health;
    else if (url === "/api/repos") body = fixture.repos;
    else if (url.endsWith("/summary")) body = fixture.summary;
    else if (url.endsWith("/status")) body = { repository: "octo/commerce-api", github_token_configured: true };
    else if (url.endsWith("/runs")) body = fixture.runs;
    else if (url.endsWith("/sync")) body = {};
    else if (/\/runs\/\d+$/.test(url)) body = { analysis: fixture.analysis };
    else if (url.endsWith("/reports")) body = { findings: [], security_report_reason: "No security report for this run." };
    else if (url.endsWith("/chat")) body = {
      answer: "Inventory thresholds are checked in **is_low_stock**.\n\n```python\nreturn product.quantity <= product.reorder_level\n```",
      sources: fixture.sources,
    };
    else if (url.includes("/search?")) body = fixture.sources.map((source) => ({ ...source, symbols: "is_low_stock" }));
    else throw new Error("Unexpected fetch: " + url);
    return { ok: true, status: 200, json: async () => body };
  };
  // Fixed fixtures do not need background refresh; product timers remain untouched.
  window.setInterval = () => 1;
  window.clearInterval = () => {};
}

async function smoke() {
  const html = fs.readFileSync(path.join(root, "frontend/index.html"), "utf8");
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "http://localhost/" });
  const { window } = dom;
  const fixture = createFixture();
  const calls = [];
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  try {
    installFetch(window, fixture, calls);
    for (const name of ["app.js", "pipeline.js"]) {
      const source = fs.readFileSync(path.join(root, "frontend", name), "utf8");
      assert.ok(!source.includes("inner" + "HTML"), `${name} must use safe DOM construction`);
      new vm.Script(source, { filename: name }).runInContext(dom.getInternalVMContext());
    }
    await settle();
    for (const id of originalIds) assert.ok(window.document.getElementById(id), `preserve #${id}`);
    assert.equal(window.document.querySelectorAll("[id]").length,
      new Set([...window.document.querySelectorAll("[id]")].map((element) => element.id)).size);
    for (const element of window.document.querySelectorAll("*")) {
      for (const attribute of element.attributes) {
        assert.ok(!/^on/i.test(attribute.name), "no inline event handlers");
      }
    }
    assert.equal(window.document.querySelectorAll("style, [style], script:not([src])").length, 0);
    for (const element of window.document.querySelectorAll("[src], link[href], use[href]")) {
      const resource = element.getAttribute("src") || element.getAttribute("href");
      assert.ok(!/^(?:https?:)?\/\//i.test(resource) || /^https:\/\/github\.com\//i.test(resource),
        `offline resource: ${resource}`);
    }
    for (const name of ["style.css", "pipeline.css"]) {
      const css = fs.readFileSync(path.join(root, "frontend", name), "utf8");
      assert.ok(!/@import/i.test(css), "no external imports");
      for (const match of css.matchAll(/url\(\s*["']?([^\s"')]+)/gi)) {
        assert.ok(!/^(?:https?:)?\/\//i.test(match[1]) || /^https:\/\/github\.com\//i.test(match[1]));
      }
    }
    const tabs = [...window.document.querySelectorAll(".tab")];
    assert.deepEqual(tabs.map((tab) => tab.dataset.mode), ["chat", "search", "dashboard", "pipeline"]);
    assert.deepEqual(tabs.map((tab) => tab.textContent.trim()),
      ["Ask the repo", "Semantic search", "Dashboard", "Pipeline"]);
    const checkPanel = (mode) => {
      assert.equal(window.document.getElementById("chat-panel").hidden, mode !== "chat");
      assert.equal(window.document.getElementById("search-panel").hidden, mode !== "search");
      assert.equal(window.document.getElementById("pipeline-panel").hidden,
        !["dashboard", "pipeline"].includes(mode));
      assert.equal(window.document.querySelectorAll('[role="tab"][aria-selected="true"]').length, 1);
      const active = window.document.querySelector('[role="tab"][aria-selected="true"]');
      assert.equal(active.dataset.mode, mode);
      assert.equal(window.document.getElementById(active.getAttribute("aria-controls"))
        .getAttribute("aria-labelledby"), active.id);
    };
    for (const tab of tabs) { tab.click(); await settle(); checkPanel(tab.dataset.mode); }
    tabs[0].click(); tabs[0].focus();
    for (const mode of ["search", "dashboard", "pipeline", "chat"]) {
      window.document.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await settle(); checkPanel(mode);
      assert.equal(window.document.activeElement.dataset.mode, mode);
    }
    for (const [key, mode] of [["ArrowLeft", "pipeline"], ["Home", "chat"], ["End", "pipeline"]]) {
      window.document.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));
      await settle(); checkPanel(mode);
    }
    tabs[0].click();
    window.document.getElementById("chat-input").value = "How does inventory work?";
    window.document.getElementById("chat-form").dispatchEvent(new window.Event("submit", { cancelable: true }));
    await settle();
    assert.equal(window.document.querySelectorAll(".msg").length, 2);
    assert.ok(window.document.querySelector(".source"));
    tabs[1].click();
    window.document.getElementById("search-input").value = "is_low_stock";
    window.document.getElementById("search-form").dispatchEvent(new window.Event("submit", { cancelable: true }));
    await settle();
    assert.ok(window.document.querySelector(".result .snippet"));
    tabs[2].click(); await settle();
    assert.equal(window.document.querySelectorAll(".dashboard-card").length, 5);
    assert.match(window.document.getElementById("pipeline-panel").textContent, /Run #8 on main/);
    assert.equal(window.document.querySelector("svg.score-trend polyline").namespaceURI, "http://www.w3.org/2000/svg");
    fixture.summary = { branches: [], report_errors: [], latest_with_reports: null, last_10_scores: [] };
    tabs[3].click(); tabs[2].click(); await settle();
    assert.equal([...window.document.querySelectorAll(".dashboard-card strong")]
      .filter((node) => node.textContent === "No data").length, 5);
    assert.equal(window.document.querySelectorAll(".score-trend circle").length, 0);
    assert.ok(calls.some((call) => call.url.endsWith("/chat") && call.method === "POST"));
    assert.ok(calls.some((call) => call.url.endsWith("/search?q=is_low_stock&k=8")));
    process.stdout.write("UI smoke passed: 22 preserved IDs; four tabs by click, arrows, Home/End; chat/search; KPI/no-data; safe DOM; offline resources.\n");
  } finally { window.close(); }
}

module.exports = { createFixture, installFetch };
if (require.main === module) smoke().catch((error) => { console.error(error); process.exitCode = 1; });

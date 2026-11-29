"use strict";

/* Pipeline tab: GitHub Actions runs, job status and AI failure analysis.
   Reuses helpers from app.js (state, api, el, renderRichText, selectedRepo, updatePanels). */
(function () {
  const panel = document.getElementById("pipeline-panel");
  if (!panel) return;

  const view = {
    repoId: null, runs: [], status: null, summary: null, reports: {}, explaining: {}, loadingReports: {}, error: "", syncing: false,
    selectedRunId: null, pendingRender: false, pendingRenderTimer: null,
    open: {}, analyzing: {}, errors: {}, timer: null, loaded: false, summaryRepoId: null, mode: null,
  };

  /* ---------- helpers ---------- */
  const base = (id) => "/api/repos/" + encodeURIComponent(id) + "/pipeline";
  const safeUrl = (url) => (/^https:\/\/github\.com\//.test(url || "") ? url : "");

  function ago(iso) {
    const then = Date.parse(iso);
    if (!then) return "";
    const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
    if (seconds < 60) return "just now";
    if (seconds < 3600) return Math.round(seconds / 60) + " min ago";
    if (seconds < 86400) return Math.round(seconds / 3600) + " h ago";
    return Math.round(seconds / 86400) + " d ago";
  }

  function outcome(item) {
    if (item.status && item.status !== "completed") return { icon: "●", cls: "running", label: item.status.replace("_", " ") };
    switch (item.conclusion) {
      case "success": return { icon: "✓", cls: "ok", label: "passed" };
      case "failure": case "timed_out": return { icon: "✕", cls: "bad", label: "failed" };
      default: return { icon: "○", cls: "idle", label: item.conclusion || "unknown" };
    }
  }

  function link(text, url) {
    const safe = safeUrl(url);
    if (!safe) return null;
    const a = el("a", "ext", text);
    a.href = safe; a.target = "_blank"; a.rel = "noopener noreferrer";
    return a;
  }

  /* ---------- data ---------- */
  async function loadRuns(repoId) {
    view.runs = await api(base(repoId) + "/runs");
    view.loaded = true;
  }

  async function loadSummary(repoId) {
    view.summary = await api(base(repoId) + "/summary");
    view.summaryRepoId = repoId;
  }

  async function loadReport(runId) {
    view.errors["report-" + runId] = "";
    view.loadingReports[runId] = true;
    delete view.reports[runId];
    render();
    try { view.reports[runId] = await api(base(view.repoId) + "/runs/" + runId + "/reports", { method: "POST" }); }
    catch (err) { view.errors["report-" + runId] = err.message; }
    finally {
      view.loadingReports[runId] = false;
      render();
    }
  }

  async function explainSecurity(runId) {
    view.explaining[runId] = true; render();
    try { view.reports[runId].explanation = await api(base(view.repoId) + "/runs/" + runId + "/security/explain", { method: "POST" }, 180000); }
    catch (err) { view.errors["explain-" + runId] = err.message; }
    view.explaining[runId] = false; render();
  }

  async function sync(repoId) {
    view.syncing = true; view.error = ""; render();
    try {
      await api(base(repoId) + "/sync", { method: "POST" });
    } catch (err) {
      view.error = err.message;
    }
    try { await loadRuns(repoId); } catch (err) { view.error = view.error || err.message; }
    view.syncing = false; render();
  }

  async function analyze(runId, force) {
    const repoId = view.repoId;
    view.analyzing[runId] = true; view.errors[runId] = ""; view.open[runId] = true; render();
    try {
      await api(base(repoId) + "/runs/" + runId + "/analyze" + (force ? "?force=true" : ""), { method: "POST" }, 180000);
      await loadRuns(repoId);
    } catch (err) {
      view.errors[runId] = err.message;
    }
    view.analyzing[runId] = false; render();
  }

  async function activate(repoId) {
    if (view.repoId !== repoId) {
      Object.assign(view, { repoId, runs: [], status: null, summary: null, reports: {}, explaining: {}, loadingReports: {}, error: "", open: {}, analyzing: {}, errors: {}, loaded: false, selectedRunId: null, pendingRender: false });
      render();
      try { view.status = await api(base(repoId) + "/status"); } catch (err) { view.error = err.message; }
      try { await loadRuns(repoId); } catch (err) { view.error = view.error || err.message; }
      render();
      sync(repoId);
    }
    startTimer();
  }

  function startTimer() {
    if (view.timer) return;
    view.timer = setInterval(async () => {
      if (!view.repoId || !["pipeline", "dashboard"].includes(state.mode) || document.hidden) return;
      try {
        const previousRuns = JSON.stringify(view.runs);
        await loadRuns(view.repoId);
        if (state.mode === "dashboard") {
          await loadSummary(view.repoId);
          render();
        } else if (JSON.stringify(view.runs) !== previousRuns) {
          render();
        }
      } catch (_) { /* keep the last good data */ }
    }, 15000);
  }

  function stopTimer() {
    if (view.timer) { clearInterval(view.timer); view.timer = null; }
  }

  /* ---------- rendering ---------- */
  function chip(text, cls) { return el("span", "chip " + (cls || ""), text); }

  function renderToolbar() {
    const bar = el("div", "pl-toolbar");
    const title = el("div");
    title.appendChild(el("h2", "pl-title", "CI/CD pipeline"));
    title.appendChild(el("div", "muted", view.status ? view.status.repository : ""));
    bar.appendChild(title);

    const right = el("div", "pl-actions");
    if (view.status) {
      right.appendChild(chip(view.status.github_token_configured ? "GitHub token set" : "No GitHub token",
        view.status.github_token_configured ? "exact" : "warn"));
    }
    const button = el("button", "primary", view.syncing ? "Syncing…" : "Sync from GitHub");
    button.disabled = view.syncing;
    button.setAttribute("aria-busy", String(view.syncing));
    button.addEventListener("click", () => sync(view.repoId));
    right.appendChild(button);
    bar.appendChild(right);
    return bar;
  }

  function renderAnalysis(run, analysis) {
    const card = el("div", "analysis");
    card.appendChild(el("h3", "analysis-title", analysis.summary || "Analysis"));

    const chips = el("div", "analysis-chips");
    chips.appendChild(chip(analysis.category.replace("_", " "), "cat"));
    chips.appendChild(chip("confidence: " + analysis.confidence, "conf-" + analysis.confidence));
    if (analysis.failing_step) chips.appendChild(chip("step: " + analysis.failing_step));
    card.appendChild(chips);

    if (analysis.root_cause) {
      card.appendChild(el("h4", null, "Root cause"));
      const box = el("div", "analysis-text");
      renderRichText(box, analysis.root_cause);
      card.appendChild(box);
    }
    if (analysis.files && analysis.files.length) {
      card.appendChild(el("h4", null, "Files to look at"));
      const list = el("ul", "analysis-files");
      analysis.files.forEach((f) => {
        const item = el("li");
        item.appendChild(el("code", null, f.path + (f.line ? ":" + f.line : "")));
        if (f.reason) item.appendChild(document.createTextNode(" - " + f.reason));
        list.appendChild(item);
      });
      card.appendChild(list);
    }
    if (analysis.suggested_fix) {
      card.appendChild(el("h4", null, "Suggested fix"));
      const box = el("div", "analysis-text");
      renderRichText(box, analysis.suggested_fix);
      card.appendChild(box);
    }

    const meta = el("div", "analysis-meta");
    const used = (analysis.context_files || []).length;
    meta.appendChild(document.createTextNode(
      used ? "Based on the job log and " + used + " code chunk" + (used === 1 ? "" : "s") + " from the repository index."
           : "Based on the job log only (no repository code was available)."));
    if (analysis.context_may_be_stale) {
      meta.appendChild(el("div", "warn-text",
        "The index was built from a different commit than this run, so the code shown to the AI may differ."));
    }
    if (analysis.parse_error) {
      meta.appendChild(el("div", "warn-text", "The model did not return structured output; showing its raw reply."));
    }
    card.appendChild(meta);

    if (used) {
      const details = el("details", "sources");
      details.appendChild(el("summary", null, "Code context used"));
      const ul = el("ul", "analysis-files");
      analysis.context_files.forEach((label) => ul.appendChild(el("li", null, label)));
      details.appendChild(ul);
      card.appendChild(details);
    }
    const again = el("button", "link-button", "Re-analyze");
    again.addEventListener("click", () => analyze(run.run_id, true));
    card.appendChild(again);
    return card;
  }

  function renderRun(run) {
    const result = outcome(run);
    const card = el("article", "run " + result.cls);

    const head = el("div", "run-head");
    head.appendChild(el("span", "run-icon " + result.cls, result.icon));
    const main = el("div", "run-main");
    const line = el("div", "run-title");
    line.appendChild(el("strong", null, run.name + " #" + (run.run_number || run.run_id)));
    line.appendChild(chip(run.branch || "-", "branch"));
    line.appendChild(el("code", "sha", (run.head_sha || "").slice(0, 7)));
    line.appendChild(chip(result.label, "state-" + result.cls));
    main.appendChild(line);
    main.appendChild(el("div", "run-msg", run.message));
    head.appendChild(main);

    const side = el("div", "run-side");
    side.appendChild(el("span", "muted", ago(run.created_at)));
    const gh = link("GitHub ↗", run.html_url);
    if (gh) side.appendChild(gh);
    head.appendChild(side);
    card.appendChild(head);

    if (run.jobs && run.jobs.length) {
      const jobs = el("div", "run-jobs");
      run.jobs.forEach((job) => {
        const r = outcome(job);
        const c = chip(r.icon + " " + job.name, "job-" + r.cls);
        c.title = job.failed_steps && job.failed_steps.length ? "Failed: " + job.failed_steps.join(", ") : r.label;
        jobs.appendChild(c);
      });
      card.appendChild(jobs);
    }

    if (run.conclusion === "failure" || run.conclusion === "timed_out") {
      const actions = el("div", "run-actions");
      if (view.analyzing[run.run_id]) {
        actions.appendChild(el("span", "muted", "Reading the log and the related code…"));
      } else if (run.analyzed) {
        const toggle = el("button", null, view.open[run.run_id] ? "Hide analysis" : "Show AI analysis");
        toggle.addEventListener("click", () => { view.open[run.run_id] = !view.open[run.run_id]; render(); });
        actions.appendChild(toggle);
        if (!view.open[run.run_id]) actions.appendChild(el("span", "muted", run.analysis_summary));
      } else {
        const go = el("button", "primary", "Analyze failure with AI");
        go.addEventListener("click", () => analyze(run.run_id, false));
        actions.appendChild(go);
      }
      card.appendChild(actions);
      if (view.errors[run.run_id]) card.appendChild(el("p", "error", view.errors[run.run_id]));
      if (run.analyzed && view.open[run.run_id]) {
        // the list endpoint omits the full analysis, so fetch it on demand
        const holder = el("div", "analysis-holder");
        card.appendChild(holder);
        fetchAnalysis(run, holder);
      }
    }
    return card;
  }

  const analysisCache = {};
  async function fetchAnalysis(run, holder) {
    const key = view.repoId + ":" + run.run_id + ":" + run.analysis_summary;
    try {
      if (!analysisCache[key]) {
        analysisCache[key] = (await api(base(view.repoId) + "/runs/" + run.run_id)).analysis;
      }
      holder.replaceChildren(renderAnalysis(run, analysisCache[key]));
    } catch (err) {
      holder.replaceChildren(el("p", "error", err.message));
    }
  }

  function render() {
    const currentSelector = panel.querySelector('select[aria-label="Run security report"]');
    if (currentSelector && document.activeElement === currentSelector) {
      view.pendingRender = true;
      return;
    }
    if (view.pendingRenderTimer) {
      clearTimeout(view.pendingRenderTimer);
      view.pendingRenderTimer = null;
    }
    view.pendingRender = false;
    panel.replaceChildren(renderToolbar());
    if (state.mode === "dashboard") renderDashboard();
    if (view.status && !view.status.github_token_configured) {
      panel.appendChild(el("p", "banner",
        "No GITHUB_TOKEN is set. You can list public runs (60 requests per hour), but downloading logs " +
        "and AI failure analysis need a token. Add GITHUB_TOKEN to .env and restart the server."));
    }
    const reportErrors = view.summary && view.summary.report_errors;
    if (state.mode === "dashboard" && reportErrors && reportErrors.length) {
      const error = reportErrors[0];
      panel.appendChild(el("p", "banner", "Reports unavailable: " + error.message + " (run " + error.run_id + ")"));
    }
    if (view.error) panel.appendChild(el("p", "error", view.error));

    const list = el("div", "runs");
    if (!view.runs.length) {
      list.appendChild(el("p", "muted", view.loaded && !view.syncing
        ? "No workflow runs found yet. Push a commit to the repository, then click Sync."
        : "Loading runs…"));
    }
    view.runs.forEach((run) => list.appendChild(renderRun(run)));
    panel.appendChild(list);
    if (state.mode === "pipeline") {
      const findings = el("section", "findings-card");
      findings.appendChild(el("h3", null, "Security findings"));
      const controls = el("div", "findings-controls");
      const selectControl = el("div", "select-control");
      const selector = el("select"); selector.setAttribute("aria-label", "Run security report");
      const selectableRuns = view.runs.filter((run) => !/team approval gate/i.test(run.name || ""));
      selectableRuns.forEach((run) => {
        const option = el("option", null, run.name + " #" + (run.run_number || run.run_id));
        option.value = run.run_id;
        option.selected = String(run.run_id) === String(view.selectedRunId);
        selector.appendChild(option);
      });
      if (!selectableRuns.some((run) => String(run.run_id) === String(view.selectedRunId))) {
        view.selectedRunId = selectableRuns.length ? selectableRuns[0].run_id : null;
        if (selector.options.length) selector.options[0].selected = true;
      }
      selectControl.appendChild(selector);
      controls.appendChild(selectControl);
      const selectedRunId = Number(view.selectedRunId);
      const loading = Boolean(view.loadingReports[selectedRunId]);
      const reportButton = el("button", "primary", loading ? "Loading findings…" : "Load security findings");
      reportButton.disabled = !view.selectedRunId || loading || !selectableRuns.length;
      reportButton.setAttribute("aria-busy", String(loading));
      reportButton.addEventListener("click", () => loadReport(Number(view.selectedRunId)));
      controls.appendChild(reportButton);
      findings.appendChild(controls);
      const results = el("div", "security-results");
      findings.appendChild(results);
      panel.appendChild(findings);
      const showReport = (runId) => {
        results.replaceChildren();
        const report = view.reports[runId];
        if (report && report.findings && report.findings.length) results.appendChild(renderSecurity(report, runId));
        else if (report) results.appendChild(el(
          "p",
          "muted",
          report.security_report_reason || "No security report for this run.",
        ));
        if (view.errors["report-" + runId]) results.appendChild(el("p", "error", view.errors["report-" + runId]));
        if (view.errors["explain-" + runId]) results.appendChild(el("p", "error", view.errors["explain-" + runId]));
      };
      selector.addEventListener("change", () => {
        view.selectedRunId = Number(selector.value);
        const runId = view.selectedRunId;
        reportButton.disabled = Boolean(view.loadingReports[runId]);
        reportButton.textContent = view.loadingReports[runId] ? "Loading findings…" : "Load security findings";
        reportButton.setAttribute("aria-busy", String(Boolean(view.loadingReports[runId])));
        showReport(runId);
      });
      selector.addEventListener("blur", () => {
        if (view.pendingRender) {
          view.pendingRenderTimer = setTimeout(() => render(), 150);
        }
      });
      reportButton.addEventListener("mousedown", () => {
        if (view.pendingRenderTimer) clearTimeout(view.pendingRenderTimer);
        view.pendingRenderTimer = null;
      });
      showReport(selectedRunId);
    }
  }

  function renderDashboard() {
    const summary = view.summary;
    const cards = el("div", "dashboard-grid");
    const latest = summary && summary.latest_with_reports;
    const source = latest ? latest.run_label : "No run with reports";
    const addCard = (title, value, extra) => {
      const card = el("article", "dashboard-card");
      card.appendChild(el("h3", null, title));
      card.appendChild(el("strong", null, value));
      if (extra) card.appendChild(el("p", "muted", extra));
      cards.appendChild(card);
      return card;
    };
    const statusCard = addCard("CI status", latest ? latest.conclusion || latest.status : "No data", source);
    statusCard.classList.add("metric-status");
    if (latest) statusCard.classList.add("status-" + (latest.conclusion || "running"));
    const tests = latest && latest.tests;
    const testValue = tests ? tests.passed + " passed / " + tests.failed + " failed" : "No data";
    const testsCard = addCard("Tests", testValue, source);
    testsCard.classList.add("metric-tests");
    const coverageValue = latest && latest.parts.coverage !== null ? latest.coverage + "%" : "No data";
    const coverageCard = addCard("Coverage", coverageValue, source);
    coverageCard.classList.add("metric-coverage");
    const breakdown = latest
      ? "Security " + (latest.parts.security === null ? "No data" : latest.security)
        + " · coverage " + (latest.parts.coverage === null ? "No data" : latest.coverage + "%")
        + " · tests " + (latest.parts.tests === null ? "No data" : latest.test_pass_percent + "%")
      : "No reports are available";
    const qualityCard = addCard("Quality score", latest && latest.quality_score !== null ? String(latest.quality_score) : "No data", breakdown + " · " + source);
    qualityCard.classList.add("metric-quality");
    let securityCard;
    if (latest && latest.parts.security !== null) {
      const counts = latest.findings_by_severity;
      securityCard = addCard("Security", "Critical " + counts.critical + " · High " + counts.high + " · Medium " + counts.medium + " · Low " + counts.low, source);
      const legend = securityCard.querySelector("strong");
      legend.replaceChildren();
      ["critical", "high", "medium", "low"].forEach((severity, index) => {
        if (index) legend.appendChild(document.createTextNode(" · "));
        legend.appendChild(el("span", "severity-label severity-" + severity,
          severity[0].toUpperCase() + severity.slice(1) + " " + counts[severity]));
      });
    } else {
      securityCard = addCard("Security", "No data", source);
    }
    securityCard.classList.add("metric-security");
    panel.appendChild(cards);
    const scores = summary ? summary.last_10_scores : [];
    const namespace = "http://www.w3.org/2000/svg";
    const svgNode = (name, attributes, text) => {
      const node = document.createElementNS(namespace, name);
      Object.entries(attributes || {}).forEach(([key, value]) => node.setAttribute(key, value));
      if (text !== undefined) node.textContent = text;
      return node;
    };
    // Decorative geometry uses the existing values; accessible labels remain unchanged.
    const progress = (card, value) => {
      const bar = svgNode("svg", { class: "metric-bar", viewBox: "0 0 100 6", preserveAspectRatio: "none", "aria-hidden": "true", focusable: "false" });
      bar.appendChild(svgNode("rect", { class: "bar-track", width: 100, height: 6, rx: 3 }));
      if (value !== null) bar.appendChild(svgNode("rect", { class: "bar-value", width: Math.max(0, Math.min(100, value)), height: 6, rx: 3 }));
      card.appendChild(bar);
    };
    progress(testsCard, latest ? latest.parts.tests : null);
    progress(coverageCard, latest ? latest.parts.coverage : null);
    const gauge = svgNode("svg", { class: "quality-ring", viewBox: "0 0 120 120", "aria-hidden": "true", focusable: "false" });
    gauge.appendChild(svgNode("circle", { class: "gauge-track", cx: 60, cy: 60, r: 50 }));
    if (latest && latest.quality_score !== null) {
      gauge.appendChild(svgNode("circle", { class: "gauge-value", cx: 60, cy: 60, r: 50,
        pathLength: 100, "stroke-dasharray": latest.quality_score + " 100" }));
    }
    qualityCard.insertBefore(gauge, qualityCard.querySelector("p"));
    if (latest && latest.parts.security !== null) {
      const severityBar = svgNode("svg", { class: "metric-bar", viewBox: "0 0 100 6", preserveAspectRatio: "none", "aria-hidden": "true", focusable: "false" });
      severityBar.appendChild(svgNode("rect", { class: "bar-track", width: 100, height: 6 }));
      const counts = latest.findings_by_severity;
      const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
      let offset = 0;
      ["critical", "high", "medium", "low"].forEach((severity) => {
        const width = total ? counts[severity] * 100 / total : 0;
        severityBar.appendChild(svgNode("rect", { class: "severity-" + severity, x: offset, width, height: 6 }));
        offset += width;
      });
      securityCard.appendChild(severityBar);
    }
    const trend = svgNode("svg", { class: "score-trend", viewBox: "0 0 500 110", role: "img", "aria-label": "Quality score trend for recent runs" });
    [16, 56, 96].forEach((y) => trend.appendChild(svgNode("line", { class: "trend-grid", x1: 28, y1: y, x2: 488, y2: y, "aria-hidden": "true" })));
    trend.appendChild(svgNode("text", { x: "2", y: "14", class: "trend-axis-label" }, "100"));
    trend.appendChild(svgNode("text", { x: "2", y: "104", class: "trend-axis-label" }, "0"));
    if (scores.length) {
      const points = scores.map((item, index) => ({
        x: scores.length === 1 ? 250 : 28 + index * 460 / (scores.length - 1),
        y: 96 - item.score * 0.8,
        item,
      }));
      const polyline = svgNode("polyline", {
        points: points.map((point) => point.x + "," + point.y).join(" "),
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "3",
      });
      trend.appendChild(polyline);
      points.forEach((point) => {
        const circle = svgNode("circle", { cx: point.x, cy: point.y, r: "4", fill: "currentColor" });
        const run = view.runs.find((item) => item.run_id === point.item.run_id);
        circle.appendChild(svgNode("title", {}, "Run #" + (run ? run.run_number : point.item.run_id) + ": score " + point.item.score));
        trend.appendChild(circle);
      });
    }
    const trendCard = el("div", "trend-card");
    trendCard.appendChild(trend);
    panel.appendChild(trendCard);
  }

  function renderSecurity(report, runId) {
    const section = el("div", "security-list");
    (report.findings || []).forEach((finding) => { const row = el("article", "security-finding"); row.appendChild(el("strong", null, finding.severity.toUpperCase() + " · " + finding.rule_id)); row.appendChild(el("p", null, finding.title)); row.appendChild(el("code", null, finding.path + (finding.line ? ":" + finding.line : ""))); if (finding.package) row.appendChild(el("p", "muted", finding.package + " " + finding.installed + (finding.fixed ? " → " + finding.fixed : ""))); section.appendChild(row); });
    const button = el("button", "primary", view.explaining[runId] ? "Explaining…" : "Explain with AI"); button.disabled = Boolean(view.explaining[runId]); button.addEventListener("click", () => explainSecurity(runId)); section.appendChild(button);
    const explanation = report.explanation;
    if (explanation) { section.appendChild(el("h3", null, explanation.summary)); const actions = el("ol"); (explanation.top_actions || []).forEach((action) => actions.appendChild(el("li", null, action))); section.appendChild(actions); (explanation.findings || []).forEach((item) => { const card = el("article", "security-finding"); card.appendChild(el("strong", null, item.rule_id + " · priority " + item.priority)); card.appendChild(el("p", null, item.explanation)); card.appendChild(el("p", null, "Impact: " + item.impact)); card.appendChild(el("p", null, "Fix: " + item.fix)); section.appendChild(card); }); }
    return section;
  }

  /* ---------- hook into the existing tab logic ---------- */
  const baseUpdatePanels = updatePanels;
  updatePanels = function () {
    baseUpdatePanels();
    const repo = selectedRepo();
    const modeChanged = view.mode !== state.mode;
    const repoChanged = Boolean(repo && view.summaryRepoId !== repo.id);
    view.mode = state.mode;
    const show = Boolean(repo && repo.status === "ready") && (state.mode === "pipeline" || state.mode === "dashboard");
    panel.hidden = !show;
    if (show) activate(repo.id); else stopTimer();
    if (show && (repoChanged || modeChanged)) render();
    if (repo && repo.status === "ready" && (repoChanged || (state.mode === "dashboard" && modeChanged))) {
      loadSummary(repo.id).then(render).catch((err) => {
        view.error = err.message;
        render();
      });
    }
    if (repo && repo.status === "ready" && state.mode === "pipeline" && modeChanged && !repoChanged) {
      loadRuns(repo.id).then(render).catch((err) => {
        view.error = err.message;
        render();
      });
    }
  };
})();

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const BASE_URL = process.env.WEREQET_URL || "http://localhost:3000/";
const OUT_DIR =
  process.env.WEREQET_EVIDENCE_DIR ||
  "/home/biniyam/.gemini/antigravity/brain/43a27542-8f92-4c10-a5a5-80f9686ff0df/scratch/post_fix_evidence";
fs.mkdirSync(OUT_DIR, { recursive: true });

function findChromiumExecutable() {
  const defaultPath = chromium.executablePath();
  if (fs.existsSync(defaultPath)) return defaultPath;
  const cacheDir = path.join(process.env.HOME || "", ".cache/ms-playwright");
  if (fs.existsSync(cacheDir)) {
    for (const entry of fs.readdirSync(cacheDir)) {
      if (entry.startsWith("chromium-")) {
        const cand = path.join(cacheDir, entry, "chrome-linux64/chrome");
        if (fs.existsSync(cand)) return cand;
        const cand2 = path.join(cacheDir, entry, "chrome-linux/chrome");
        if (fs.existsSync(cand2)) return cand2;
      }
    }
  }
  return undefined;
}

const executablePath = findChromiumExecutable();
const browser = await chromium.launch({ executablePath, headless: true });

const results = {
  timestamp: new Date().toISOString(),
  ssrFirstPaint: null,
  viewports: {},
  axe: {},
  flows: {},
  adversarialShareUrl: null,
  idleRaf: null,
  stressPerf: null,
};

try {
  // 1. SSR First Paint (JS blocked) — zero tooltip flash, zero stacked-at-(0,0) notes
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.route("**/*.js", (r) => r.abort());
    await page.route("**/@vite/**", (r) => r.abort());
    await page.route("**/@farm/**", (r) => r.abort());
    await page.route("**/src/**/*.tsx", (r) => r.abort());
    await page.route("**/src/**/*.ts", (r) => r.abort());
    await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(150);

    const ssr = await page.evaluate(() => {
      const visibleTooltips = Array.from(document.querySelectorAll(".wereqet-tooltip")).filter((el) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return cs.display !== "none" && r.width > 0 && r.height > 0;
      });
      const notes = Array.from(document.querySelectorAll(".wereqet-note")).map((el) => {
        const r = el.getBoundingClientRect();
        return {
          id: el.getAttribute("data-note-id"),
          x: Math.round(r.x),
          y: Math.round(r.y),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      });
      const distinctOrigins = new Set(notes.map((n) => `${n.x},${n.y}`)).size;
      return {
        visibleTooltipsCount: visibleTooltips.length,
        notesCount: notes.length,
        distinctOrigins,
        notes,
      };
    });
    results.ssrFirstPaint = ssr;
    await page.screenshot({ path: path.join(OUT_DIR, "post_ssr_before_js.png") });
    assert.equal(ssr.visibleTooltipsCount, 0, "Expected 0 visible tooltips on SSR first paint");
    assert.equal(ssr.distinctOrigins, ssr.notesCount, "Expected all starter notes at distinct positions on SSR");
    await ctx.close();
  }

  // 2. Multi-viewport x Daylight/Night geometry + axe-core WCAG 2.2 AA check
  const viewportSpecs = [
    { name: "390x844", width: 390, height: 844 },
    { name: "768x1024", width: 768, height: 1024 },
    { name: "1280x800", width: 1280, height: 800 },
  ];

  for (const vp of viewportSpecs) {
    for (const theme of ["light", "dark"]) {
      const key = `${vp.name}_${theme}`;
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        colorScheme: theme,
      });
      await ctx.addInitScript((t) => {
        localStorage.clear();
        localStorage.setItem("wereqet-color-scheme", t);
      }, theme);
      const page = await ctx.newPage();
      const consoleErrs = [];
      const netFails = [];
      page.on("console", (m) => {
        if (m.type() === "error") consoleErrs.push(m.text());
      });
      page.on("pageerror", (e) => consoleErrs.push(String(e)));
      page.on("requestfailed", (r) => netFails.push({ url: r.url(), err: r.failure()?.errorText }));
      page.on("response", (res) => {
        if (res.status() >= 400) netFails.push({ url: res.url(), status: res.status() });
      });

      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.waitForTimeout(450);

      const geom = await page.evaluate(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const rectObj = (el) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return {
            x: Math.round(r.x),
            y: Math.round(r.y),
            right: Math.round(r.right),
            bottom: Math.round(r.bottom),
            w: Math.round(r.width),
            h: Math.round(r.height),
          };
        };
        const overlaps = (a, b) =>
          a && b && a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;

        const topHud = Array.from(document.querySelectorAll(".wereqet-hud-top > *")).map(rectObj);
        const bottomHud = rectObj(document.querySelector(".wereqet-hud-bottom"));
        const minimap = rectObj(document.querySelector(".wereqet-minimap-wrap"));
        const notes = Array.from(document.querySelectorAll(".wereqet-note")).map((el) => {
          const r = rectObj(el);
          return {
            id: el.getAttribute("data-note-id"),
            rect: r,
            clipped: r.x < 0 || r.y < 0 || r.right > vw || r.bottom > vh,
            occludedByTop: topHud.some((h) => overlaps(r, h)),
            occludedByBottom: overlaps(r, bottomHud),
            occludedByMinimap: overlaps(r, minimap),
          };
        });
        const airZ = Number(getComputedStyle(document.querySelector(".wereqet-air-canvas")).zIndex);
        const worldZ = Number(getComputedStyle(document.querySelector(".wereqet-world")).zIndex);
        const inkZ = Number(getComputedStyle(document.querySelector(".wereqet-ink-canvas")).zIndex);
        return {
          viewport: { vw, vh },
          themeAttr: document.documentElement.dataset.theme,
          zoomLabel: document.querySelector('[aria-label*="zoom"]')?.textContent?.trim(),
          zLayers: { airZ, worldZ, inkZ },
          topHudOverlap: topHud.length >= 2 ? overlaps(topHud[0], topHud[1]) : false,
          bottomMinimapOverlap: overlaps(bottomHud, minimap),
          notes,
          anyNoteClipped: notes.some((n) => n.clipped),
          anyNoteOccluded: notes.some(
            (n) => n.occludedByTop || n.occludedByBottom || n.occludedByMinimap,
          ),
        };
      });

      const axeRes = await new AxeBuilder({ page }).analyze();
      results.axe[key] = {
        violationCount: axeRes.violations.length,
        violations: axeRes.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
        })),
      };
      results.viewports[key] = { geom, consoleErrs, netFails };

      await page.screenshot({ path: path.join(OUT_DIR, `post_initial_${key}.png`) });

      // Assert viewport invariants & 0 axe violations
      assert.equal(consoleErrs.length, 0, `${key}: console errors: ${JSON.stringify(consoleErrs)}`);
      assert.equal(netFails.length, 0, `${key}: network failures: ${JSON.stringify(netFails)}`);
      assert.equal(geom.anyNoteClipped, false, `${key}: clipped notes: ${JSON.stringify(geom.notes.filter((n) => n.clipped))}`);
      assert.equal(geom.anyNoteOccluded, false, `${key}: occluded notes: ${JSON.stringify(geom.notes.filter((n) => n.occludedByTop || n.occludedByBottom || n.occludedByMinimap))}`);
      assert.equal(geom.topHudOverlap, false, `${key}: top HUD pills overlap`);
      assert.equal(geom.bottomMinimapOverlap, false, `${key}: bottom dock overlaps minimap`);
      assert.ok(geom.zLayers.airZ < geom.zLayers.worldZ && geom.zLayers.worldZ < geom.zLayers.inkZ, `${key}: invalid z-layering ${JSON.stringify(geom.zLayers)}`);
      assert.equal(axeRes.violations.length, 0, `${key}: axe violations: ${JSON.stringify(results.axe[key].violations, null, 2)}`);

      // Also verify floating toolbar clamping on narrow mobile (390x844) when selecting rightmost note!
      if (vp.width === 390 && theme === "light") {
        await page.locator('[data-note-id="n_cluster_peel"]').click();
        await page.waitForTimeout(200);
        const mobileTb = await page.evaluate(() => {
          const tb = document.querySelector(".wereqet-note-toolbar");
          if (!tb) return null;
          const r = tb.getBoundingClientRect();
          return {
            x: Math.round(r.x),
            y: Math.round(r.y),
            right: Math.round(r.right),
            bottom: Math.round(r.bottom),
            vw: window.innerWidth,
            vh: window.innerHeight,
          };
        });
        results.flows.mobileToolbarClamp = mobileTb;
        assert.ok(mobileTb && mobileTb.x >= 4 && mobileTb.right <= 386, `Mobile toolbar clipped: ${JSON.stringify(mobileTb)}`);
        await page.screenshot({ path: path.join(OUT_DIR, "post_mobile_toolbar_390.png") });
      }

      await ctx.close();
    }
  }

  // 3. Full interactive core flows (1280x800 Daylight)
  {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: "light",
      acceptDownloads: true,
    });
    await ctx.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem("wereqet-color-scheme", "light");
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    page.on("pageerror", (e) => errs.push(String(e)));

    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);

    // 3a. Idle rAF churn must be 0
    results.idleRaf = await page.evaluate(
      () =>
        new Promise((resolve) => {
          let calls = 0;
          const orig = window.requestAnimationFrame;
          window.requestAnimationFrame = function (...args) {
            calls++;
            return orig.apply(this, args);
          };
          setTimeout(() => {
            window.requestAnimationFrame = orig;
            resolve({ rafCallsIn1500ms: calls });
          }, 1500);
        }),
    );
    assert.equal(results.idleRaf.rafCallsIn1500ms, 0, "Idle rAF churn must be 0");

    // 3b. Viewport-clamped floating toolbar on rightmost note
    await page.locator('[data-note-id="n_cluster_peel"]').click();
    await page.waitForTimeout(150);
    const deskTb = await page.evaluate(() => {
      const tb = document.querySelector(".wereqet-note-toolbar");
      const layer = document.querySelector(".wereqet-note-toolbar-layer");
      if (!tb || !layer) return null;
      const r = tb.getBoundingClientRect();
      return {
        x: Math.round(r.x),
        y: Math.round(r.y),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        zIndex: Number(getComputedStyle(layer).zIndex),
        vw: window.innerWidth,
        vh: window.innerHeight,
      };
    });
    results.flows.desktopToolbarClamp = deskTb;
    assert.ok(deskTb && deskTb.x >= 8 && deskTb.right <= 1272 && deskTb.y >= 64 && deskTb.zIndex > 6);

    // 3c. Collision-free Template spawning + Pele edge-label halo + live edit
    await page.getByRole("button", { name: /Templates/i }).click();
    await page.waitForTimeout(120);
    await page.getByRole("menuitem", { name: /Flowchart/i }).click();
    await page.waitForTimeout(450);

    const tplCheck = await page.evaluate(() => {
      const notes = Array.from(document.querySelectorAll(".wereqet-note"));
      const diag = notes.find((n) => n.getAttribute("data-has-diagram") === "true");
      const dr = diag?.getBoundingClientRect();
      const overlaps = notes
        .filter((n) => n !== diag)
        .filter((n) => {
          const r = n.getBoundingClientRect();
          return dr && dr.left < r.right && dr.right > r.left && dr.top < r.bottom && dr.bottom > r.top;
        })
        .map((n) => n.getAttribute("data-note-id"));
      const peleEl = diag?.querySelector(".wereqet-pele-diagram");
      const peleBg = peleEl ? getComputedStyle(peleEl).getPropertyValue("--pele-bg").trim() : null;
      return {
        diagId: diag?.getAttribute("data-note-id"),
        overlaps,
        peleBg,
        hasLivePreview: Boolean(diag?.querySelector(".wereqet-pele-live-preview svg")),
      };
    });
    results.flows.templateSpawn = tplCheck;
    assert.equal(tplCheck.overlaps.length, 0, `Template overlapped notes: ${JSON.stringify(tplCheck.overlaps)}`);
    assert.ok(tplCheck.peleBg && tplCheck.peleBg !== "transparent", `Expected opaque paper halo for --pele-bg, got: ${tplCheck.peleBg}`);
    assert.equal(tplCheck.hasLivePreview, true, "Expected live stacked Pele SVG preview while editing");

    // Live edit flowchart and verify SVG updates synchronously
    const ta = page.locator("textarea.wereqet-note-textarea");
    const curVal = await ta.inputValue();
    await ta.fill(curVal.replace("Flick[Flick Free]", "Flick[Flick Free]\n  Group --> Ship[Done]"));
    await page.waitForTimeout(150);
    const hasDoneNode = await page.locator(".wereqet-pele-live-preview svg").textContent();
    assert.match(hasDoneNode || "", /Done/, "Live Pele preview did not update with new node");

    await page.keyboard.press("Escape");
    await page.waitForTimeout(450);

    // Ensure spawned template did NOT accidentally overlap-cluster
    const diagCluster = await page.evaluate((id) => {
      const s = JSON.parse(localStorage.getItem("wereqet-boards-v1") || "{}");
      const b = s.boards?.find((x) => x.id === s.activeBoardId);
      const n = b?.notes?.find((x) => x.id === id);
      return n?.clusterId ?? null;
    }, tplCheck.diagId);
    results.flows.templateAccidentalCluster = diagCluster;
    assert.equal(diagCluster, null, "Template note must not accidentally cluster on spawn");

    // 3d. Drag resize AND keyboard resize on Flowchart note
    const diagCard = page.locator(`[data-note-id="${tplCheck.diagId}"]`);
    await diagCard.click();
    await page.waitForTimeout(120);
    const beforeWidth = (await diagCard.boundingBox()).width;
    const resizeHandle = diagCard.locator(".wereqet-resize-handle");
    await resizeHandle.focus();
    await page.keyboard.press("Shift+ArrowRight");
    await page.waitForTimeout(150);
    const afterKbWidth = (await diagCard.boundingBox()).width;
    results.flows.keyboardResize = { beforeWidth: Math.round(beforeWidth), afterKbWidth: Math.round(afterKbWidth) };
    assert.ok(afterKbWidth >= beforeWidth + 40, `Keyboard resize failed: ${beforeWidth} -> ${afterKbWidth}`);

    // 3e. Elastic ink connector via drag + midpoint pill label
    const portBox = await diagCard.locator(".wereqet-connect-handle").boundingBox();
    const targetBox = await page.locator('[data-note-id="n_cluster_peel"]').boundingBox();
    assert.ok(portBox && targetBox);
    await page.mouse.move(portBox.x + portBox.width / 2, portBox.y + portBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    await page.locator(".wereqet-connector-input").fill("flows into");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
    const pillText = await page.locator(".wereqet-connector-pill").first().textContent();
    results.flows.connectorLabel = pillText;
    assert.equal(pillText?.trim(), "flows into");

    // 3f. Fit view (0) then test Collapsible paper stack (fold & unfold)
    await page.keyboard.press("0");
    await page.waitForTimeout(250);
    await page.locator(".wereqet-cluster-fold-btn").first().click();
    await page.waitForTimeout(200);
    const folded = await page.evaluate(() => ({
      leads: document.querySelectorAll('[data-stack-lead="true"]').length,
      hidden: document.querySelectorAll('[data-hidden-stack="true"]').length,
    }));
    assert.equal(folded.leads, 1);
    assert.ok(folded.hidden >= 1);
    await page.locator(".wereqet-stack-badge").first().click();
    await page.waitForTimeout(200);
    const unfolded = await page.evaluate(() => document.querySelectorAll('[data-hidden-stack="true"]').length);
    assert.equal(unfolded, 0);
    results.flows.collapsibleStack = { folded, unfoldedHidden: unfolded };

    // 3g. Freehand ink pen OVER notes (verify ink canvas actually paints non-zero pixels over n_flick_me!)
    await page.keyboard.press("i");
    await page.waitForTimeout(150);
    const flickBox = await page.locator('[data-note-id="n_flick_me"]').boundingBox();
    assert.ok(flickBox);
    await page.mouse.move(flickBox.x - 20, flickBox.y + 36);
    await page.mouse.down();
    await page.mouse.move(flickBox.x + flickBox.width + 20, flickBox.y + 36, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(200);

    const inkPixelsOverNote = await page.evaluate((box) => {
      const c = document.querySelector(".wereqet-ink-canvas");
      if (!c) return 0;
      const ctx = c.getContext("2d");
      const dpr = c.width / c.clientWidth;
      const data = ctx.getImageData(
        Math.round((box.x + 20) * dpr),
        Math.round((box.y + 26) * dpr),
        Math.round((box.width - 40) * dpr),
        Math.round(20 * dpr),
      ).data;
      let nonZero = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 20) nonZero++;
      }
      return nonZero;
    }, flickBox);
    results.flows.inkPixelsOverNote = inkPixelsOverNote;
    assert.ok(inkPixelsOverNote > 50, `Expected freehand ink pixels painted OVER note, got ${inkPixelsOverNote}`);
    await page.screenshot({ path: path.join(OUT_DIR, "post_ink_over_note_and_pele.png") });
    await page.keyboard.press("Escape");

    // 3h. Export PNG snapshot (verify actual download & non-empty PNG containing rasterized Pele diagram!)
    await page.getByRole("button", { name: "Share and export board" }).click();
    await page.waitForTimeout(120);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: /Export PNG snapshot/i }).click(),
    ]);
    const dlPath = path.join(OUT_DIR, "exported_board.png");
    await download.saveAs(dlPath);
    const pngSize = fs.statSync(dlPath).size;
    results.flows.exportedPngBytes = pngSize;
    assert.ok(pngSize > 15000, `Expected substantial 2x PNG snapshot, got ${pngSize} bytes`);

    // 3i. Group by color (G) + Undo (Ctrl+Z)
    await page.keyboard.press("g");
    await page.waitForTimeout(600);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);

    // 3j. Minimap pan & toggle
    const mapBox = await page.locator(".wereqet-minimap-canvas").boundingBox();
    assert.ok(mapBox);
    await page.mouse.click(mapBox.x + mapBox.width * 0.3, mapBox.y + mapBox.height * 0.3);
    await page.waitForTimeout(150);
    await page.getByRole("button", { name: "Hide mini-map" }).click();
    await page.waitForTimeout(100);
    await page.getByRole("button", { name: "Show spatial mini-map" }).click();
    await page.waitForTimeout(100);

    assert.equal(errs.length, 0, `Flow console/page errors: ${JSON.stringify(errs)}`);
    await ctx.close();
  }

  // 4. Adversarial untrusted #b= share URL live browser security test
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on("pageerror", (e) => errs.push(String(e)));

    const payload = {
      v: 2,
      n: "Untrusted Share",
      c: {},
      notes: [
        [
          '```mermaid\nflowchart LR\n  A[Click Trap] --> B[End]\n  click A "https://evil.test/phish" _self\n```',
          0,
          0,
          380,
          0,
          "parchment",
          0,
          null,
        ],
        [
          '```mermaid\ngantt\n  title Plan\n  section S\n  Task1 :a1, 2024-01-01, 1d\n  click a1 href "https://evil.test/hijack"\n```',
          420,
          0,
          380,
          0,
          "slate",
          0,
          null,
        ],
      ],
    };
    const b64 = Buffer.from(JSON.stringify(payload), "utf8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");

    await page.goto(`${BASE_URL}#b=j.${b64}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    const secCheck = await page.evaluate(() => {
      const svgs = Array.from(document.querySelectorAll(".wereqet-pele-diagram svg"));
      const html = svgs.map((s) => s.outerHTML).join("\n");
      return {
        svgCount: svgs.length,
        anchorCount: document.querySelectorAll(".wereqet-pele-diagram a").length,
        scriptCount: document.querySelectorAll(".wereqet-pele-diagram script").length,
        foreignObjectCount: document.querySelectorAll(".wereqet-pele-diagram foreignObject").length,
        containsEvilUrl: html.includes("evil.test"),
      };
    });
    results.adversarialShareUrl = { secCheck, errs };
    assert.equal(secCheck.svgCount, 2, "Expected both shared diagrams to render safely");
    assert.equal(secCheck.anchorCount, 0, "Untrusted Pele SVG must render 0 <a> links");
    assert.equal(secCheck.scriptCount, 0);
    assert.equal(secCheck.foreignObjectCount, 0);
    assert.equal(secCheck.containsEvilUrl, false);
    assert.equal(errs.length, 0);
    await ctx.close();
  }

  // 5. Seeded 100-note Stress Board Benchmark (100 notes, 15 Pele diagrams, 30 connectors, 50 ink strokes)
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(() => {
      if (window.__stressSeeded) return;
      window.__stressSeeded = true;
      const tones = ["parchment", "butter", "terracotta", "sage", "slate", "blush"];
      const notes = [];
      for (let i = 0; i < 100; i++) {
        const col = i % 10;
        const row = Math.floor(i / 10);
        const isDiag = i < 15;
        const text = isDiag
          ? `Diagram ${i + 1}\n\`\`\`mermaid\nflowchart LR\n  A${i}[Input ${i}] --> B${i}{Check}\n  B${i} -->|Yes| C${i}[Ship]\n  B${i} -->|No| D${i}[Retry]\n\`\`\``
          : `Stress Note #${i + 1}\n- [ ] Task item A\n- [x] Task item B`;
        notes.push({
          id: `n_stress_${i}`,
          text,
          x: (col - 5) * 320,
          y: (row - 5) * 230,
          width: isDiag ? 380 : 236,
          angle: ((i % 5) - 2) * 0.4,
          tone: tones[i % tones.length],
          pinned: i % 17 === 0,
          clusterId: i < 20 ? `c_stress_${Math.floor(i / 4)}` : null,
          zOrder: i + 1,
          createdAt: Date.now() + i,
        });
      }
      const clusters = {};
      for (let c = 0; c < 5; c++) {
        clusters[`c_stress_${c}`] = { id: `c_stress_${c}`, label: `Cluster ${c + 1}` };
      }
      const connectors = [];
      for (let i = 0; i < 30; i++) {
        connectors.push({
          id: `conn_stress_${i}`,
          fromId: `n_stress_${i}`,
          toId: `n_stress_${i + 1}`,
          label: i % 3 === 0 ? `link ${i}` : undefined,
          color: i % 2 === 0 ? "ink" : "accent",
        });
      }
      const strokes = [];
      const colors = ["ink", "accent", "sage", "slate"];
      for (let i = 0; i < 50; i++) {
        const bx = (i % 10 - 5) * 300;
        const by = (Math.floor(i / 10) - 2) * 250;
        const pts = [];
        for (let p = 0; p < 16; p++) {
          pts.push([bx + p * 12, by + Math.sin(p * 0.6) * 18]);
        }
        strokes.push({
          id: `st_stress_${i}`,
          color: colors[i % colors.length],
          width: 2.6,
          points: pts,
        });
      }
      const board = {
        id: "board_stress",
        name: "Stress Desk (100)",
        updatedAt: Date.now(),
        camera: { x: 0, y: 0, zoom: 0.7 },
        clusters,
        notes,
        connectors,
        strokes,
      };
      localStorage.setItem(
        "wereqet-boards-v1",
        JSON.stringify({ version: 1, activeBoardId: board.id, boards: [board] }),
      );
    });
    const page = await ctx.newPage();
    const t0 = Date.now();
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    const loadMs = Date.now() - t0;

    await page.evaluate(() => {
      const deltas = [];
      let last = performance.now();
      let active = true;
      function tick(now) {
        deltas.push(now - last);
        last = now;
        if (active) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
      window.__stopPerf = () => {
        active = false;
        deltas.sort((a, b) => a - b);
        const p50 = deltas[Math.floor(deltas.length * 0.5)] || 0;
        const p95 = deltas[Math.floor(deltas.length * 0.95)] || 0;
        const max = deltas[deltas.length - 1] || 0;
        const droppedOver33ms = deltas.filter((d) => d > 33.3).length;
        return {
          frames: deltas.length,
          p50Ms: Number(p50.toFixed(2)),
          p95Ms: Number(p95.toFixed(2)),
          maxMs: Number(max.toFixed(2)),
          droppedOver33ms,
        };
      };
    });

    // Pan & drag on 100-note stress board
    await page.mouse.move(640, 400);
    await page.mouse.down();
    for (let s = 1; s <= 15; s++) {
      await page.mouse.move(640 - s * 14, 400 - s * 8);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(150);

    const target = page.locator('[data-note-id="n_stress_45"]');
    const box = await target.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 40, box.y + 30);
    await page.mouse.down();
    for (let s = 1; s <= 12; s++) {
      await page.mouse.move(box.x + 40 + s * 15, box.y + 30 + s * 6);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();

    const frameStats = await page.evaluate(() => window.__stopPerf());

    await page.waitForTimeout(1200);
    const stressIdleRaf = await page.evaluate(
      () =>
        new Promise((resolve) => {
          let calls = 0;
          const orig = window.requestAnimationFrame;
          window.requestAnimationFrame = function (...args) {
            calls++;
            return orig.apply(this, args);
          };
          setTimeout(() => {
            window.requestAnimationFrame = orig;
            resolve({ rafCallsIn1500ms: calls });
          }, 1500);
        }),
    );

    const inpClickMs = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const el = document.querySelector('[data-note-id="n_stress_55"]');
          if (!el) return resolve(null);
          const start = performance.now();
          el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
          requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve(Number((performance.now() - start).toFixed(2))));
          });
        }),
    );

    results.stressPerf = {
      loadMs,
      frameStats,
      stressIdleRaf,
      inpClickMs,
      renderedDiagrams: await page.locator(".wereqet-pele-diagram svg").count(),
      renderedNotes: await page.locator(".wereqet-note").count(),
    };
    assert.equal(results.stressPerf.renderedNotes, 100);
    assert.equal(results.stressPerf.renderedDiagrams, 15);
    assert.equal(stressIdleRaf.rafCallsIn1500ms, 0, "Stress board must have 0 idle rAF churn");
    await ctx.close();
  }
} finally {
  await browser.close();
}

const outPath = path.join(OUT_DIR, "post_fix_report.json");
fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
console.log("ALL PLAYWRIGHT E2E + AXE + SECURITY + STRESS CHECKS PASSED!");
console.log(JSON.stringify({
  ssrFirstPaint: {
    visibleTooltipsCount: results.ssrFirstPaint.visibleTooltipsCount,
    distinctOrigins: results.ssrFirstPaint.distinctOrigins,
    notesCount: results.ssrFirstPaint.notesCount,
  },
  axeViolations: Object.fromEntries(Object.entries(results.axe).map(([k, v]) => [k, v.violationCount])),
  viewportSummary: Object.fromEntries(
    Object.entries(results.viewports).map(([k, v]) => [
      k,
      {
        zoom: v.geom.zoomLabel,
        clipped: v.geom.anyNoteClipped,
        occluded: v.geom.anyNoteOccluded,
        zLayers: v.geom.zLayers,
        consoleErrs: v.consoleErrs.length,
        netFails: v.netFails.length,
      },
    ]),
  ),
  flows: results.flows,
  adversarialShareUrl: results.adversarialShareUrl,
  idleRaf: results.idleRaf,
  stressPerf: results.stressPerf,
}, null, 2));

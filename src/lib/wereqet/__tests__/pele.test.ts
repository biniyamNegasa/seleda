import assert from "node:assert/strict";
import test from "node:test";
import {
  isPeleLoaded,
  MAX_PELE_DIAGRAM_CHARS,
  MAX_PELE_DIAGRAM_LINES,
  noteHasPeleDiagram,
  parseNoteSegments,
  preloadPele,
  renderPeleDiagram,
  renderPeleDiagramForCanvas,
  sanitizePeleSvg,
} from "../pele.ts";
import {
  DESK_TEMPLATES,
  findCollisionFreeOrigin,
  instantiateTemplate,
} from "../templates.ts";

test("parseNoteSegments splits prose and fenced mermaid/pele blocks (including unclosed live fence)", () => {
  const mixed = [
    "Architecture notes",
    "```mermaid",
    "flowchart LR",
    "  A[Client] --> B[Desk]",
    "```",
    "Follow-up item",
  ].join("\n");

  const segs = parseNoteSegments(mixed);
  assert.equal(segs.length, 3);
  assert.equal(segs[0].kind, "text");
  assert.equal(segs[1].kind, "diagram");
  assert.equal(segs[2].kind, "text");
  assert.equal(noteHasPeleDiagram(mixed), true);

  // Unclosed fence while user is still typing
  const typing = "Live draft\n```pele\ngraph TD\n  X --> Y";
  const typingSegs = parseNoteSegments(typing);
  assert.equal(typingSegs.length, 2);
  assert.equal(typingSegs[1].kind, "diagram");

  // Standalone Pele/Mermaid syntax without fences
  const standalone = "sequenceDiagram\n  Alice->>Bob: Hello";
  const standaloneSegs = parseNoteSegments(standalone);
  assert.equal(standaloneSegs.length, 1);
  assert.equal(standaloneSegs[0].kind, "diagram");
  assert.equal(noteHasPeleDiagram(standalone), true);

  // Regular plain note must not be detected as diagram
  assert.equal(noteHasPeleDiagram("Buy coffee\n- [ ] Roast beans"), false);
});

test("renderPeleDiagram lazy-loads Pele, produces clean SVG, and canvas export produces XML-valid single width/height", async () => {
  assert.equal(isPeleLoaded(), false, "Pele should not be loaded until first diagram render");
  const pending = renderPeleDiagram("flowchart LR\n  A[Start] --> B[Ship]", "n_test");
  assert.equal(pending.ok, false);
  assert.equal(pending.ok === false && pending.pending, true);

  await preloadPele();
  assert.equal(isPeleLoaded(), true);

  const res = renderPeleDiagram("flowchart LR\n  A[Start] --> B[Ship]", "n_test");
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.match(res.svg, /^<svg[\s>]/);
    assert.ok(res.width > 0 && res.height > 0);
  }

  const canvasRes = renderPeleDiagramForCanvas(
    "flowchart LR\n  A[Start] --> B[Ship]",
    "#f8f1df",
    false,
  );
  assert.ok(canvasRes);
  assert.match(canvasRes.svg, /--pele-bg:\s*#f8f1df/);
  const openTag = canvasRes.svg.match(/<svg\b[^>]*>/)?.[0] ?? "";
  assert.equal((openTag.match(/\bwidth="/g) || []).length, 1, "Must not emit duplicate width attribute");
  assert.equal((openTag.match(/\bheight="/g) || []).length, 1, "Must not emit duplicate height attribute");
  assert.equal((openTag.match(/\bxmlns="/g) || []).length, 1, "Must have single xmlns attribute");
  assert.ok(canvasRes.width > 0 && canvasRes.height > 0);

  // Non-hex CSS injection in paperFill must fall back safely
  const safeFillRes = renderPeleDiagramForCanvas(
    "flowchart LR\n  A --> B",
    "red; background: url(https://evil.test)",
    false,
  );
  assert.ok(safeFillRes);
  assert.equal(safeFillRes.svg.includes("evil.test"), false);
});

test("adversarial security: Pele disables navigation links, blocks DoS, and sanitizes XSS/SVG vectors", async () => {
  await preloadPele();
  // 1. click directive attempting _self tab hijack or javascript: URI
  const linkPayloads = [
    'flowchart LR\n  A[Click Me] --> B[Next]\n  click A "https://evil.test/phish" _self',
    'flowchart LR\n  A[Click Me]\n  click A "javascript:alert(1)" _blank',
    'gantt\n  title Plan\n  section S\n  Task1 :a1, 2024-01-01, 1d\n  click a1 href "https://evil.test/"',
  ];
  for (const payload of linkPayloads) {
    const res = renderPeleDiagram(payload, '" onload="alert(1)');
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(/<a\b/i.test(res.svg), false, "Must never emit <a> links in diagram SVG");
      assert.equal(/evil\.test/i.test(res.svg), false, "Must not leak untrusted click URL");
      assert.equal(/\bon\w+\s*=/i.test(res.svg), false, "Must not emit event handlers");
      assert.equal(/javascript:/i.test(res.svg), false, "Must not emit javascript: URIs");
    }
  }

  // 2. Direct sanitizer defense-in-depth against raw malicious SVG strings
  const hostileSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">',
    '<script>alert(1)</script>',
    '<foreignObject><body onload="alert(2)">x</body></foreignObject>',
    '<a href="javascript:alert(3)" target="_self"><rect width="10" height="10" onclick="alert(4)" style="fill:url(https://evil.test/a.svg);stroke:red"/></a>',
    '<use href="https://evil.test/x.svg#p"/>',
    '<image href="data:image/svg+xml,<svg onload=alert(5)>"/>',
    '<animate attributeName="href" to="javascript:alert(6)"/>',
    '<text x="0" y="10">Safe label</text>',
    "</svg>",
  ].join("");

  const clean = sanitizePeleSvg(hostileSvg);
  assert.match(clean, /^<svg\b/);
  assert.match(clean, /Safe label/);
  assert.equal(/<script/i.test(clean), false);
  assert.equal(/<foreignObject/i.test(clean), false);
  assert.equal(/<a\b/i.test(clean), false);
  assert.equal(/<use\b/i.test(clean), false);
  assert.equal(/<image\b/i.test(clean), false);
  assert.equal(/<animate\b/i.test(clean), false);
  assert.equal(/\bon\w+\s*=/i.test(clean), false);
  assert.equal(/javascript:/i.test(clean), false);
  assert.equal(/evil\.test/i.test(clean), false);

  // Non-SVG string must be rejected
  assert.equal(sanitizePeleSvg("<script>alert(1)</script>"), "");

  // 3. Oversized DoS diagram inputs must be rejected cleanly
  const tooManyLines = "flowchart LR\n" + Array.from({ length: MAX_PELE_DIAGRAM_LINES + 10 }, (_, i) => `  N${i}-->N${i + 1}`).join("\n");
  const lineRes = renderPeleDiagram(tooManyLines, "dos");
  assert.equal(lineRes.ok, false);

  const tooManyChars = "flowchart LR\n  A[" + "x".repeat(MAX_PELE_DIAGRAM_CHARS + 50) + "]";
  const charRes = renderPeleDiagram(tooManyChars, "dos2");
  assert.equal(charRes.ok, false);

  // 4. Malformed syntax must return ok: false without throwing
  const bad = renderPeleDiagram("flowchart LR\n  A[[[broken -> ???", "bad");
  assert.equal(bad.ok, false);
});

test("instantiateTemplate and findCollisionFreeOrigin avoid overlapping existing notes", () => {
  const obstacles = [
    { x: -380, y: -116, w: 236, h: 196 },
    { x: 30, y: -146, w: 252, h: 176 },
    { x: 288, y: -142, w: 232, h: 146 },
    { x: 32, y: 64, w: 250, h: 104 },
    { x: -362, y: 126, w: 232, h: 186 },
  ];

  const pos = findCollisionFreeOrigin(380, 280, 0, 0, obstacles, 24);
  for (const o of obstacles) {
    const overlaps =
      pos.x < o.x + o.w &&
      pos.x + 380 > o.x &&
      pos.y < o.y + o.h &&
      pos.y + 280 > o.y;
    assert.equal(overlaps, false, `Placed origin (${pos.x},${pos.y}) must not overlap obstacle (${o.x},${o.y})`);
  }

  for (const tpl of DESK_TEMPLATES) {
    const out = instantiateTemplate(tpl.id, 0, 0, 5, obstacles);
    assert.ok(out.notes.length >= 1, `Template ${tpl.id} should create at least one note`);
    for (const n of out.notes) {
      for (const o of obstacles) {
        const overlaps =
          n.x < o.x + o.w &&
          n.x + n.width > o.x &&
          n.y < o.y + o.h &&
          n.y + 120 > o.y;
        assert.equal(overlaps, false, `Template ${tpl.id} note overlapped obstacle`);
      }
    }
    if (tpl.id === "pros-cons") {
      assert.equal(out.notes.length, 2);
      assert.ok(out.notes[0].clusterId);
      assert.equal(out.notes[0].clusterId, out.notes[1].clusterId);
    } else if (tpl.id === "flowchart" || tpl.id === "sequence" || tpl.id === "mindmap") {
      assert.equal(noteHasPeleDiagram(out.notes[0].text), true);
    }
  }
});

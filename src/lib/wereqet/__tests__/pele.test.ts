import assert from "node:assert/strict";
import test from "node:test";
import {
  noteHasPeleDiagram,
  parseNoteSegments,
  renderPeleDiagram,
  renderPeleDiagramForCanvas,
} from "../pele.ts";
import { DESK_TEMPLATES, instantiateTemplate } from "../templates.ts";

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

test("renderPeleDiagram produces clean SVG and canvas export inlines CSS tokens", () => {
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
  assert.match(canvasRes.svg, /width="/);
  assert.ok(canvasRes.width > 0 && canvasRes.height > 0);
});

test("instantiateTemplate builds valid notes for all quick desk templates", () => {
  for (const tpl of DESK_TEMPLATES) {
    const out = instantiateTemplate(tpl.id, 100, 200, 5);
    assert.ok(out.notes.length >= 1, `Template ${tpl.id} should create at least one note`);
    if (tpl.id === "pros-cons") {
      assert.equal(out.notes.length, 2);
      assert.ok(out.notes[0].clusterId);
      assert.equal(out.notes[0].clusterId, out.notes[1].clusterId);
    } else if (tpl.id === "flowchart" || tpl.id === "sequence" || tpl.id === "mindmap") {
      assert.equal(noteHasPeleDiagram(out.notes[0].text), true);
    }
  }
});

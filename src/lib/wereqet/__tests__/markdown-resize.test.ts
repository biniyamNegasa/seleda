import assert from "node:assert/strict";
import test from "node:test";
import {
  applyMarkdownFormat,
  continueMarkdownListOnEnter,
  parseInlineMarkdown,
  parseMarkdownBlocks,
  stripInlineMarkdown,
} from "../markdown.ts";
import { sanitizeBoard } from "../storage/sanitize.ts";
import { decodeBoardFromHash, encodeBoardToShareUrl } from "../storage/share-url.ts";
import { NOTE_MAX_HEIGHT, NOTE_MAX_WIDTH, NOTE_MIN_HEIGHT, type Board } from "../types.ts";

test("parseMarkdownBlocks parses headings, lists, checklists, quotes, rules, and code blocks", () => {
  const sample = [
    "# Title",
    "## Subtitle",
    "- [ ] Open item",
    "  - [x] Nested done",
    "- Bullet point",
    "1. First step",
    "> A quiet quote",
    "---",
    "```ts",
    "const x = 1;",
    "```",
  ].join("\n");

  const blocks = parseMarkdownBlocks(sample, 0);
  assert.deepEqual(
    blocks.map((b) => b.kind),
    ["heading", "heading", "checklist", "checklist", "bullet", "ordered", "quote", "hr", "code-block"],
  );
  assert.equal(blocks[0].kind === "heading" && blocks[0].level, 1);
  assert.equal(blocks[1].kind === "heading" && blocks[1].level, 2);
  assert.equal(blocks[3].kind === "checklist" && blocks[3].indent, 1);
  assert.equal(blocks[3].kind === "checklist" && blocks[3].checked, true);
  assert.equal(blocks[8].kind === "code-block" && blocks[8].code, "const x = 1;");
});

test("parseInlineMarkdown handles rich styling and strictly blocks unsafe link protocols", () => {
  const tokens = parseInlineMarkdown(
    "**Bold** *italic* `code` ~~old~~ ==hi== [docs](https://example.com/a) snake_case_var",
  );
  assert.ok(tokens.some((t) => t.kind === "bold" && t.text === "Bold"));
  assert.ok(tokens.some((t) => t.kind === "italic" && t.text === "italic"));
  assert.ok(tokens.some((t) => t.kind === "code" && t.text === "code"));
  assert.ok(tokens.some((t) => t.kind === "strike" && t.text === "old"));
  assert.ok(tokens.some((t) => t.kind === "highlight" && t.text === "hi"));
  assert.ok(tokens.some((t) => t.kind === "link" && t.href === "https://example.com/a" && t.label === "docs"));
  // snake_case_var must NOT be italicized
  assert.equal(tokens.some((t) => t.kind === "italic" && t.text.includes("case")), false);

  // Adversarial XSS / javascript: link checks
  const evil = parseInlineMarkdown(
    "[trap](javascript:alert(1)) [data](data:text/html,<script>alert(1)</script>) <script>x</script>",
  );
  assert.equal(evil.some((t) => t.kind === "link"), false);
  assert.equal(stripInlineMarkdown("**Hello** [world](https://example.com)"), "Hello world");
});

test("applyMarkdownFormat and continueMarkdownListOnEnter support smooth editing workflows", () => {
  const bolded = applyMarkdownFormat("hello world", 6, 11, "bold");
  assert.equal(bolded.value, "hello **world**");
  const unbolded = applyMarkdownFormat(bolded.value, bolded.selectionStart, bolded.selectionEnd, "bold");
  assert.equal(unbolded.value, "hello world");

  const headed = applyMarkdownFormat("Idea", 0, 4, "heading");
  assert.equal(headed.value, "## Idea");
  const unheaded = applyMarkdownFormat(headed.value, headed.selectionStart, headed.selectionEnd, "heading");
  assert.equal(unheaded.value, "Idea");

  const nextNum = continueMarkdownListOnEnter("1. First", 8);
  assert.deepEqual(nextNum, { value: "1. First\n2. ", caret: 12 });

  const clearedEmptyBullet = continueMarkdownListOnEnter("- ", 2);
  assert.deepEqual(clearedEmptyBullet, { value: "", caret: 0 });
});

test("custom note height and wider width clamp safely and round-trip in v2 share URLs", async () => {
  const sanitized = sanitizeBoard({
    id: "b_size",
    name: "Sized",
    notes: [
      { id: "n1", text: "Wide & tall", width: 5000, height: 5000 },
      { id: "n2", text: "Tiny", width: 50, height: 10 },
      { id: "n3", text: "Auto height", width: 320 },
    ],
  });
  assert.ok(sanitized);
  assert.equal(sanitized.notes[0].width, NOTE_MAX_WIDTH);
  assert.equal(sanitized.notes[0].height, NOTE_MAX_HEIGHT);
  assert.equal(sanitized.notes[1].height, NOTE_MIN_HEIGHT);
  assert.equal(sanitized.notes[2].height, undefined);

  const board: Board = {
    id: "b_share",
    name: "Sized Board",
    updatedAt: 1000,
    camera: { x: 0, y: 0, zoom: 1 },
    clusters: {},
    connectors: [],
    strokes: [],
    notes: [
      {
        id: "n1",
        text: "# Heading\n**Bold** body",
        x: 10,
        y: 20,
        width: 820,
        height: 240,
        angle: 0,
        tone: "parchment",
        pinned: false,
        clusterId: null,
        zOrder: 1,
        createdAt: 1,
      },
      {
        id: "n2",
        text: "Auto-height card",
        x: 300,
        y: 20,
        width: 240,
        angle: 0,
        tone: "butter",
        pinned: false,
        clusterId: null,
        zOrder: 2,
        createdAt: 2,
      },
    ],
  };

  const { url } = await encodeBoardToShareUrl(board, "https://wereqet.test/");
  const decoded = await decodeBoardFromHash(url.slice(url.indexOf("#")));
  assert.ok(decoded);
  assert.equal(decoded.notes[0].width, 820);
  assert.equal(decoded.notes[0].height, 240);
  assert.equal(decoded.notes[1].height, undefined);
});

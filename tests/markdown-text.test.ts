import { describe, expect, it } from "vitest";
import {
  applyMarkdownShortcut,
  looksLikeMarkdown,
  markdownToParagraphs,
  paragraphsToMarkdown,
  parseInlineMarkdown,
} from "../src/canvas/MarkdownRich";
import type { RichTextParagraph } from "../src/types/elements";

const text = (p: RichTextParagraph) => p.runs.map((r) => r.text).join("");

describe("Markdown in text boxes", () => {
  it("parses inline emphasis, highlights, code and links", () => {
    const runs = parseInlineMarkdown("a **bold** *it* ~~gone~~ ==mark== `x` [site](https://e.org) snake_case_name");
    expect(runs.find((r) => r.text === "bold")?.bold).toBe(true);
    expect(runs.find((r) => r.text === "it")?.italic).toBe(true);
    expect(runs.find((r) => r.text === "gone")?.strike).toBe(true);
    expect(runs.find((r) => r.text === "mark")?.highlight).toBe("#fde047");
    expect(runs.find((r) => r.text === "x")?.highlight).toBeTruthy();
    expect(runs.find((r) => r.text === "site")?.underline).toBe(true);
    expect(runs.map((r) => r.text).join("")).toContain("snake_case_name");
  });

  it("converts pasted documents: headings, lists, tasks, quotes, callouts, code", () => {
    const md = [
      "# Gravity",
      "Plain line one",
      "continues here.",
      "",
      "- item",
      "  - nested",
      "1. first",
      "- [x] done",
      "- [ ] todo",
      "> [!note]",
      "> Look again at that dot. That's **here**.",
      "```",
      "F = ma",
      "```",
    ].join("\n");
    const ps = markdownToParagraphs(md);
    expect(ps[0]).toMatchObject({ style: "h1" });
    expect(text(ps[0])).toBe("Gravity");
    expect(text(ps[1])).toBe("Plain line one continues here.");
    expect(ps[2]).toMatchObject({ list: "bullet" });
    expect(ps[3]).toMatchObject({ list: "bullet", indent: 1 });
    expect(ps[4]).toMatchObject({ list: "number" });
    expect(ps[5]).toMatchObject({ list: "check", checked: true });
    expect(ps[6].checked).toBeUndefined();
    expect(ps[7]).toMatchObject({ style: "quote" });
    expect(text(ps[7])).toBe("Note");
    expect(ps[7].runs[0].bold).toBe(true);
    expect(ps[8].style).toBe("quote");
    expect(ps[8].runs.find((r) => r.text === "here")?.bold).toBe(true);
    expect(ps[9]).toMatchObject({ style: "code" });
    expect(text(ps[9])).toBe("F = ma");
  });

  it("only treats Markdown-looking pastes as Markdown", () => {
    expect(looksLikeMarkdown("> [!note]\n> hi")).toBe(true);
    expect(looksLikeMarkdown("some **bold** text")).toBe(true);
    expect(looksLikeMarkdown("Just a sentence, 3 * 4 = 12.")).toBe(false);
  });

  it("applies shortcuts as they are typed", () => {
    const h = applyMarkdownShortcut({ runs: [{ text: "## " }] }, 3)!;
    expect(h.paragraph.style).toBe("h2");
    expect(text(h.paragraph)).toBe("");
    expect(applyMarkdownShortcut({ runs: [{ text: "- " }] }, 2)!.paragraph.list).toBe("bullet");
    expect(applyMarkdownShortcut({ runs: [{ text: "[x] " }] }, 4)!.paragraph).toMatchObject({ list: "check", checked: true });

    const b = applyMarkdownShortcut({ runs: [{ text: "say **hi**" }] }, 10)!;
    expect(text(b.paragraph)).toBe("say hi");
    expect(b.paragraph.runs.find((r) => r.text === "hi")?.bold).toBe(true);
    expect(b.caret).toBe(6);

    // "**hi*" (half-typed bold) must not turn into italic
    expect(applyMarkdownShortcut({ runs: [{ text: "**hi*" }] }, 5)).toBeNull();
    const i = applyMarkdownShortcut({ runs: [{ text: "an *idea*" }] }, 9)!;
    expect(i.paragraph.runs.find((r) => r.text === "idea")?.italic).toBe(true);
  });

  it("round-trips back to Markdown", () => {
    const md = "# Title\n- **bold** and *it*\n- [x] done\n> quoted\n```\ncode\n```";
    expect(paragraphsToMarkdown(markdownToParagraphs(md))).toBe(md);
    expect(paragraphsToMarkdown(markdownToParagraphs("# T"), 3)).toBe("#### T");
  });
});

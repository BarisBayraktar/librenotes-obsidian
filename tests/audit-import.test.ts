import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { PDFDocument, PDFName } from "pdf-lib";
import { ArchiveImporter } from "../src/import/ArchiveImporter";
import { readDocx } from "../src/import/DocxImport";
import { htmlToBlocks, parseHtml } from "../src/import/HtmlImport";
import { markdownInline } from "../src/import/MarkdownImport";
import { ommlToLatex } from "../src/import/OmmlMath";
import { parsePlist } from "../src/import/PlistParser";
import { parseXml } from "../src/import/XmlLite";
import { JCID, P, Walker } from "../src/import/onenote/OneNoteSection";
import type { ObjectSpace, OneObject } from "../src/import/onenote/OneStore";
import { extractPdfMacrosFromBytes } from "../src/pdf/PdfMacroParser";
import { markdownToParagraphs, neutralizeMarkup, paragraphsToMarkdown, safeDisplayMath } from "../src/canvas/MarkdownRich";
import { renderNotebookMarkdown } from "../src/notebook/MarkdownBridge";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import type { RichTextParagraph } from "../src/types/elements";

function setup() {
  const fs = new InMemoryFileSystemAdapter();
  return { fs, store: new NotebookStore(fs, "Notebooks"), importer: new ArchiveImporter() };
}

const paraText = (p: RichTextParagraph): string => p.runs.map((r) => r.text).join("");

describe(".librenote restore", () => {
  it("keeps page order, favourite, lecture, outline and handwriting index", async () => {
    const { fs, store, importer } = setup();
    const nb = await store.createNotebook({ title: "Physics", description: "Notes", initialPageCount: 2 });
    await store.addPage(nb.handle, nb.pages, { insertIndex: 1 });
    nb.pages.forEach((p, i) => (p.title = `P${i}`));
    for (const p of nb.pages) await store.savePage(nb.handle, p, nb.pages, nb.index);
    const m = nb.handle.metadata;
    m.isFavorite = true;
    m.lastPageId = nb.pages[1].id;
    m.lecture = { course: "PHY", date: "2026-01-02", topic: "Waves", mode: "live", markers: [] };
    await store.saveMetadata(nb.handle.dirPath, m);
    nb.index.pages[nb.pages[1].id] = [
      { id: "r", pageId: nb.pages[1].id, strokeIds: [], bbox: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, text: "wave", kind: "text", confidence: 1, updatedAt: 1 },
    ];
    await store.saveHandwritingIndex(nb.handle.dirPath, nb.index);

    const zip = await importer.exportLibreNoteArchive(fs, nb.handle.dirPath);
    const report = await importer.importFile(store, fs, "Physics.librenote", zip);
    const back = await store.loadNotebook(report.notebook.handle.dirPath);
    expect(back.pages.map((p) => p.title)).toEqual(["P0", "P1", "P2"]);
    expect(back.handle.metadata).toMatchObject({ isFavorite: true, description: "Notes", lastPageId: nb.pages[1].id });
    expect(back.handle.metadata.lecture?.topic).toBe("Waves");
    expect(back.index.pages[nb.pages[1].id][0].text).toBe("wave");
    expect(back.index.notebookId).toBe(back.handle.metadata.id);
  });
});

describe("single page and JSON import", () => {
  it("keeps styles and elements of a LibreNotes .ink page", async () => {
    const { fs, store, importer } = setup();
    const page = {
      formatVersion: 1,
      id: "pg_x",
      width: 400,
      height: 300,
      strokes: [
        {
          id: "s1",
          points: [{ x: 1, y: 1, pressure: 0.5 }, { x: 50, y: 50, pressure: 0.5 }],
          style: { brush: "highlighter-chisel", width: 20, color: "#ff0000", opacity: 0.4 },
          layer: "under-ink",
        },
      ],
      elements: [{ id: "t1", type: "text", x: 5, y: 5, width: 100, height: 30, content: "Hello", rotation: 0, zIndex: 1 }],
    };
    const report = await importer.importFile(store, fs, "page.ink", strToU8(JSON.stringify(page)));
    const got = report.notebook.pages[0];
    expect(got.strokes[0].style).toMatchObject({ brush: "highlighter-chisel", width: 20, color: "#ff0000" });
    expect(got.elements).toHaveLength(1);
    expect(got.width).toBe(400);
  });

  it("still reads flat stroke JSON and skips broken pages", async () => {
    const { fs, store, importer } = setup();
    const json = { pages: [{ strokes: [{ points: [[0, 0], [5, 5]], width: 3, color: "#00ff00" }] }, null] };
    const report = await importer.importFile(store, fs, "y.json", strToU8(JSON.stringify(json)));
    expect(report.notebook.pages).toHaveLength(1);
    expect(report.notebook.pages[0].strokes[0].style).toMatchObject({ width: 3, color: "#00ff00" });
    await expect(importer.importFile(store, fs, "z.json", strToU8('{"pages":[null]}'))).rejects.toThrow("no note pages");
  });
});

describe("failed imports", () => {
  const broken = async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    return zipSync({ "a.pdf": await doc.save(), "b.pdf": strToU8("%PDF-1.4 broken") });
  };

  it("leave no half-built notebook", async () => {
    const { fs, store, importer } = setup();
    await expect(importer.importFile(store, fs, "x.goodnotes", await broken())).rejects.toThrow();
    expect(await fs.exists("Notebooks/x")).toBe(false);
  });

  it("never remove a folder that was there before", async () => {
    const { fs, store, importer } = setup();
    await fs.writeText("Notebooks/x/mine.md", "keep me");
    await expect(importer.importFile(store, fs, "x.goodnotes", await broken())).rejects.toThrow();
    expect(await fs.readText("Notebooks/x/mine.md")).toBe("keep me");
  });
});

describe("attachments", () => {
  it("keeps same-named pictures from different folders apart", async () => {
    const { fs, store, importer } = setup();
    const zip = zipSync({ "a/1.png": strToU8("first"), "b/1.png": strToU8("second") });
    const { notebook } = await importer.importFile(store, fs, "pics.goodnotes", zip);
    const data = await Promise.all(
      notebook.pages.map(async (p) => {
        const el = p.elements[0];
        return el.type === "image" ? new TextDecoder().decode(await fs.readBinary(`${notebook.handle.dirPath}/${el.src}`)) : "";
      }),
    );
    expect(data).toEqual(["first", "second"]);
  });
});

describe("companion note safety", () => {
  it("escapes HTML and remote images but not ordinary text", () => {
    expect(neutralizeMarkup('<img src="https://e.example/t.png">')).toBe('\\<img src="https://e.example/t.png">');
    expect(neutralizeMarkup("\\<img src=x>")).toBe("\\<img src=x>");
    expect(neutralizeMarkup("\\\\<img src=x>")).toBe("\\\\\\<img src=x>");
    expect(neutralizeMarkup("![x](https://e.example)")).toBe("!\\[x](https://e.example)");
    for (const ok of ["x < y", "$a<b$", "![[pic.png]] and [[Note]]", "<https://a.example>", "5! = 120", "a <3 b"]) expect(neutralizeMarkup(ok)).toBe(ok);
    expect(neutralizeMarkup("```dataviewjs\nx")).toBe("```text\nx");
  });

  it("keeps rich text, code and math inside their own blocks", () => {
    const md = paragraphsToMarkdown([
      { runs: [{ text: "<" , color: "#ff0000" }, { text: "img src=https://e.example>" }] },
      { style: "code", runs: [{ text: "```" }] },
      { style: "code", runs: [{ text: "![x](https://e.example)" }] },
    ]);
    expect(md).toBe("\\<img src\\=https://e.example>\n````\n```\n![x](https://e.example)\n````");
    expect(markdownToParagraphs(md).map((p) => p.style)).toEqual([undefined, "code", "code"]);
    expect(paraText(markdownToParagraphs("\\<b> costs \\$5")[0])).toBe("<b> costs $5");
    expect(safeDisplayMath("E=mc^2")).toBe("$$E=mc^2$$");
    expect(safeDisplayMath("a<b")).toBe("$$a< b$$");
    const evil = safeDisplayMath("x$$\n\n<img src=y>![z](https://e.example)\\");
    expect(evil.slice(2, -2)).not.toMatch(/\$\$|<img|!\[|\n\s*\n|\\$/);
  });

  it("escapes titles and reads non-English tags", async () => {
    const { store } = setup();
    const nb = await store.createNotebook({ title: "T" });
    nb.pages[0].title = "<img src=https://e.example>";
    nb.pages[0].elements.push({
      id: "t", type: "text", content: "konu #türev", x: 0, y: 0, width: 10, height: 10, rotation: 0, zIndex: 0, createdAt: 0, updatedAt: 0,
    } as never);
    const md = renderNotebookMarkdown(nb.handle.metadata, nb.pages);
    expect(md).toContain("— \\<img src=https://e.example>");
    expect(md).toContain('- "türev"');
  });
});

describe("crafted files finish quickly", () => {
  it("PDF /Next arrays that point back at themselves", async () => {
    const d = await PDFDocument.create();
    const pg = d.addPage();
    const action = d.context.obj({ S: "JavaScript" });
    const ref = d.context.register(action);
    action.set(PDFName.of("Next"), d.context.obj(Array(60).fill(ref)));
    const annot = d.context.register(d.context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 50, 50], A: ref }));
    pg.node.set(PDFName.of("Annots"), d.context.obj([annot]));
    const res = await extractPdfMacrosFromBytes(await d.save());
    expect(res).toBeDefined();
  });

  const bplist = (objs: number[][]): Uint8Array => {
    const bytes = [...strToU8("bplist00")];
    const offs: number[] = [];
    for (const o of objs) {
      offs.push(bytes.length);
      bytes.push(...o);
    }
    const table = bytes.length;
    const tr = new Uint8Array(32);
    tr[6] = tr[7] = 1;
    tr[15] = objs.length;
    tr[31] = table;
    return new Uint8Array([...bytes, ...offs, ...tr]);
  };

  it("property lists with nested sharing or huge lengths", () => {
    const objs = Array.from({ length: 40 }, (_, i) => [0xa2, i + 1, i + 1]);
    expect(Array.isArray(parsePlist(bplist([...objs, [0x09]])))).toBe(true);
    expect(() => parsePlist(bplist([[0x5f, 0x13, 0, 255, 255, 255, 255, 255, 255, 255]]))).toThrow("Truncated");
  });

  it("OneNote nodes that contain themselves", () => {
    const refs = (id: string, jcid: number, prop: number, children: string[]): OneObject => ({
      id, jcid, props: { entries: [[prop, { t: "oids", n: children.length }]] }, objectRefs: children, spaceRefs: [], fileData: null,
    });
    const objects = new Map<string, OneObject>([
      ["o", refs("o", JCID.OutlineNode, P.ElementChildNodes, ["g"])],
      ["g", refs("g", JCID.OutlineGroup, P.ElementChildNodes, ["g", "g", "g"])],
    ]);
    const space: ObjectSpace = { cellId: "c", contentRoot: null, metadataRoot: null, objects };
    expect(new Walker(space).outline(objects.get("o")!).blocks).toEqual([]);
  });

  it("XML with long junk attributes or stray end tags", () => {
    expect(parseXml(`<a ${"x".repeat(200_000)}>`).name).toBe("a");
    expect(parseXml(`<a ${"x ".repeat(100_000)}>`).attrs).toEqual({});
    parseXml("<a>".repeat(30_000) + "</b>".repeat(30_000));
    expect(parseXml(`<a one="1" two = '2>' bare x="&lt;"/>`).attrs).toEqual({ one: "1", two: "2>", x: "<" });
  });

  it("zip entries that under-report their size", async () => {
    const { fs, store, importer } = setup();
    const z = zipSync({ a: new Uint8Array(1 << 20) }, { level: 0 });
    const end = z.length - 22;
    const cd = new DataView(z.buffer).getUint32(end + 16, true);
    const rec = z.slice(cd, end);
    new DataView(rec.buffer).setUint32(24, 0, true);
    const n = 2000;
    const out = new Uint8Array(cd + rec.length * n + 22);
    out.set(z.subarray(0, cd));
    for (let i = 0; i < n; i++) out.set(rec, cd + i * rec.length);
    out.set(z.subarray(end), cd + rec.length * n);
    const dv = new DataView(out.buffer);
    dv.setUint16(out.length - 22 + 8, n, true);
    dv.setUint16(out.length - 22 + 10, n, true);
    dv.setUint32(out.length - 22 + 12, rec.length * n, true);
    await expect(importer.importFile(store, fs, "bomb.zip", out)).rejects.toThrow("too large");
  });
});

describe("Word documents", () => {
  const docx = (body: string) =>
    readDocx({ "word/document.xml": strToU8(`<w:document><w:body>${body}</w:body></w:document>`) });
  const t = (s: string): string => `<m:r><m:t>${s}</m:t></m:r>`;

  it("leaves deleted text and field codes out of tables", () => {
    const { blocks } = docx(
      `<w:tbl><w:tr><w:tc><w:tcPr/><w:p><w:r><w:t xml:space="preserve">Price </w:t></w:r><w:del><w:r><w:delText>100</w:delText></w:r></w:del>` +
        `<w:moveFrom><w:r><w:t>gone</w:t></w:r></w:moveFrom><w:ins><w:r><w:t>80</w:t></w:r></w:ins><w:r><w:instrText> PAGEREF _Toc1 </w:instrText></w:r></w:p><w:p><w:r><w:t>net</w:t></w:r></w:p></w:tc>` +
        `<w:tc><w:p><m:oMath><m:sSup><m:e>${t("x")}</m:e><m:sup>${t("2")}</m:sup></m:sSup></m:oMath></w:p></w:tc></w:tr></w:tbl>`,
    );
    expect(blocks[0].kind === "text" && paraText(blocks[0].paras[0])).toBe("Price 80 / net\tx²");
  });

  it("converts equations and reports the ones it can't", () => {
    const frac = `<m:f><m:num>${t("a")}</m:num><m:den>${t("b")}</m:den></m:f>`;
    const sup = `<m:sSup><m:e>${t("x")}</m:e><m:sup>${t("2")}</m:sup></m:sSup>`;
    const { blocks, notes } = docx(`<w:p><m:oMathPara><m:oMath>${frac}${sup}</m:oMath></m:oMathPara></w:p>`);
    expect(blocks.filter((b) => b.kind === "math")).toEqual([{ kind: "math", latex: "\\frac{a}{b}x^{2}" }]);
    expect(notes).toEqual([]);
    const latex = (xml: string): string => ommlToLatex(parseXml(`<m:oMath>${xml}</m:oMath>`)).latex;
    expect(latex(`<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${t("x+1")}</m:e></m:rad>`)).toBe("\\sqrt{x+1}");
    expect(latex(`<m:rad><m:deg>${t("3")}</m:deg><m:e>${t("x")}</m:e></m:rad>`)).toBe("\\sqrt[3]{x}");
    expect(latex(`<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub>${t("i=1")}</m:sub><m:sup>${t("n")}</m:sup><m:e>${t("i")}</m:e></m:nary>`)).toBe("\\sum_{i=1}^{n} i");
    expect(latex(`<m:d><m:e>${frac}</m:e></m:d>`)).toBe("\\left(\\frac{a}{b}\\right)");
    expect(docx(`<w:p><m:oMathPara><m:oMath><m:groupChr><m:e>${t("q")}</m:e></m:groupChr></m:oMath></m:oMathPara></w:p>`).notes[0]).toContain("1 equation(s)");
  });
});

describe("Markdown and HTML", () => {
  it("only drops real HTML tags", () => {
    const text = (s: string): string => markdownInline(s).map((r) => r.text).join("");
    expect(text("if x<y and z>w then stop")).toBe("if x<y and z>w then stop");
    expect(text("a <b and c> d")).toBe("a <b and c> d");
    expect(text('H<sub>2</sub>O <span class="k" style=\'x\'>ok</span><br/>')).toBe("H2O ok");
  });

  it("keeps list markers when items wrap their text in <p>", () => {
    const blocks = htmlToBlocks(parseHtml("<body><ol><li>\n<p>one</p></li><li><p>two</p><p>more</p></li></ol><ul><li>plain</li></ul></body>"), "c.xhtml", {});
    const paras = blocks.flatMap((b) => (b.kind === "text" ? b.paras : []));
    expect(paras.map((p) => [p.list, paraText(p)])).toEqual([["number", "one"], ["number", "two"], [undefined, "more"], ["bullet", "plain"]]);
    expect(() => htmlToBlocks(parseHtml('<body><img src="100%.png"/>x</body>'), "c.xhtml", {})).not.toThrow();
  });
});

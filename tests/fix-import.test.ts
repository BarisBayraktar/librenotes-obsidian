import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gzipSync, strToU8, zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { ArchiveImporter } from "../src/import/ArchiveImporter";
import { imageSize } from "../src/import/DocumentFlow";
import { htmlToBlocks, parseHtml } from "../src/import/HtmlImport";
import { latexToBlocks } from "../src/import/LatexImport";
import { markdownToBlocks } from "../src/import/MarkdownImport";
import { parseXmlPlist } from "../src/import/PlistParser";
import { starMathToLatex } from "../src/import/StarMath";
import { JCID, P, Walker } from "../src/import/onenote/OneNoteSection";
import type { ObjectSpace, OneObject, PropValue } from "../src/import/onenote/OneStore";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import type { ImageElement, TextElement } from "../src/types/elements";
import type { PageData } from "../src/types/notebook";

function setup() {
  const fs = new InMemoryFileSystemAdapter();
  return { fs, store: new NotebookStore(fs, "Notebooks"), importer: new ArchiveImporter() };
}

async function run(name: string, bytes: Uint8Array) {
  const { fs, store, importer } = setup();
  const report = await importer.importFile(store, fs, name, bytes);
  const back = await store.loadNotebook(report.notebook.handle.dirPath);
  return { report, pages: back.pages, notes: report.notes.join("\n"), fs, dir: report.notebook.handle.dirPath };
}

const images = (pages: PageData[]): ImageElement[] => pages.flatMap((p) => p.elements.filter((e): e is ImageElement => e.type === "image"));
const texts = (pages: PageData[]): TextElement[] => pages.flatMap((p) => p.elements.filter((e): e is TextElement => e.type === "text"));
const words = (pages: PageData[]): string => texts(pages).map((t) => t.content).join("\n");

function png(width: number, height: number): Uint8Array {
  const out = new Uint8Array(33);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(out.buffer);
  dv.setUint32(16, width);
  dv.setUint32(20, height);
  return out;
}

const EMF = (() => {
  const out = new Uint8Array(48);
  out[0] = 1;
  out.set(strToU8(" EMF"), 40);
  return out;
})();
const SVG = strToU8('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect/></svg>');

function docx(body: string, extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({ "word/document.xml": strToU8(`<w:document><w:body>${body}</w:body></w:document>`), ...extra });
}

function odf(type: string, body: string, extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({
    mimetype: strToU8(`application/vnd.oasis.opendocument.${type}`),
    "content.xml": strToU8(`<office:document-content><office:body>${body}</office:body></office:document-content>`),
    ...extra,
  });
}

describe("pictures", () => {
  it("names SVG by content and reports pictures no browser can draw instead of placing them", async () => {
    const body = ["rId1", "rId2"].map((id) => `<w:p><w:r><w:drawing><a:blip r:embed="${id}"/></w:drawing></w:r></w:p>`).join("");
    const rels = '<Relationships><Relationship Id="rId1" Target="media/a.emf"/><Relationship Id="rId2" Target="media/b.bin"/></Relationships>';
    const { report, pages, notes, fs, dir } = await run(
      "p.docx",
      docx(body, { "word/_rels/document.xml.rels": strToU8(rels), "word/media/a.emf": EMF, "word/media/b.bin": SVG }),
    );
    expect(images(pages).map((i) => i.src)).toEqual(["attachments/b.svg"]);
    expect(notes).toMatch(/1 picture\(s\) in a format/);
    expect(await fs.exists(`${dir}/attachments/a.emf`)).toBe(true);
    expect(report.preservation).toBe("partial");
  });

  it("does not place an undrawable single picture but keeps the file", async () => {
    const { pages, notes, fs, dir } = await run("scan.png", EMF);
    expect(images(pages)).toHaveLength(0);
    expect(notes).toMatch(/format that can't be shown/);
    expect(await fs.exists(`${dir}/attachments/scan.png`)).toBe(true);
  });

  it("reads the size of every common format, turned as the photo's EXIF says", () => {
    const gif = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 40, 0, 20, 0, 0]);
    const bmp = new Uint8Array(30);
    bmp.set([0x42, 0x4d]);
    new DataView(bmp.buffer).setUint32(14, 40, true);
    new DataView(bmp.buffer).setInt32(18, 40, true);
    new DataView(bmp.buffer).setInt32(22, -20, true);
    const webp = new Uint8Array(30);
    webp.set(strToU8("RIFF"));
    webp.set(strToU8("WEBPVP8X"), 8);
    webp.set([39, 0, 0, 19, 0, 0], 24);
    for (const data of [gif, bmp, webp]) expect(imageSize(data)).toEqual({ width: 40, height: 20 });
    expect(imageSize(SVG)).toEqual({ width: 200, height: 100 });
    // SOI, an EXIF block saying "quarter turn" (6), then a frame header 40 wide and 20 high
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0,
      0xff, 0xc0, 0, 11, 8, 0, 20, 0, 40, 1, 1, 0x11, 0,
    ]);
    expect(imageSize(jpeg)).toEqual({ width: 20, height: 40 });
  });

  it("keeps a picture's shape when it is imported", async () => {
    const [single] = images((await run("wide.png", png(800, 200))).pages);
    expect(single.width / single.height).toBeCloseTo(4);
    const [archived] = images((await run("pics.zip", zipSync({ "a.png": png(800, 200) }))).pages);
    expect(archived.width / archived.height).toBeCloseTo(4);
  });

  it("adds an archive's pictures after its PDF, leaving previews out", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([612, 792]);
    const zip = zipSync({
      "doc.pdf": await pdf.save(),
      "Images/photo.png": png(300, 100),
      "thumbnail.png": png(30, 40),
      "previews/1.png": png(30, 40),
    });
    const { report, pages, notes } = await run("n.goodnotes", zip);
    expect(pages).toHaveLength(2);
    expect(images(pages).map((i) => i.alt)).toEqual(["Images/photo.png"]);
    expect(pages[1].pdfBackground).toBeUndefined();
    expect(pages[1].width).toBeGreaterThan(pages[1].height);
    expect(notes).toMatch(/2 preview or thumbnail/);
    expect(report.flattenedItemCount).toBe(2);
  });
});

describe("Noteshelf and OneNote", () => {
  it("reports annotations it could not convert and keeps the recordings", async () => {
    const db = Uint8Array.from(atob(readFileSync(new URL("./fixtures/noteshelf-annotations.db.b64", import.meta.url), "utf8")), (c) => c.charCodeAt(0));
    const pdf = await PDFDocument.create();
    pdf.addPage([612, 792]);
    const plist = `<plist><dict><key>pages</key><array><dict><key>uuid</key><string>U</string><key>associatedPDFFileName</key><string>P.ns_pdf</string><key>associatedPageIndex</key><integer>1</integer></dict></array></dict></plist>`;
    // The picture annotation's file is missing from the archive
    const zip = zipSync({ "Document.plist": strToU8(plist), "Templates/P.ns_pdf": await pdf.save(), "Annotations/U": db, "Recordings/r.m4a": new Uint8Array([1, 2]) });
    const { report, notes } = await run("c.noteshelf", zip);
    expect(notes).toMatch(/1 handwriting, shape or picture annotation\(s\)/);
    expect(report.preservation).toBe("partial");
    expect(report.importedAudioCount).toBe(1);
  });

  it("keeps the pictures of OneNote table cells", () => {
    const node = (id: string, jcid: number, prop?: number, children: string[] = [], fileData: Uint8Array | null = null): OneObject => {
      const entries: [number, PropValue][] = prop === undefined ? [] : [[prop, { t: "oids", n: children.length }]];
      return { id, jcid, props: { entries }, objectRefs: children, spaceRefs: [], fileData };
    };
    const objects = new Map(
      [
        node("o", JCID.OutlineNode, P.ElementChildNodes, ["e"]),
        node("e", JCID.OutlineElementNode, P.ContentChildNodes, ["t"]),
        node("t", JCID.TableNode, P.ElementChildNodes, ["r"]),
        node("r", JCID.TableRowNode, P.ElementChildNodes, ["c"]),
        node("c", JCID.TableCellNode, P.ElementChildNodes, ["ce"]),
        node("ce", JCID.OutlineElementNode, P.ContentChildNodes, ["i"]),
        node("i", JCID.ImageNode, P.PictureContainer, ["p"]),
        node("p", 0, undefined, [], png(4, 4)),
      ].map((n) => [n.id, n]),
    );
    const space: ObjectSpace = { cellId: "c", contentRoot: null, metadataRoot: null, objects };
    expect(new Walker(space).outline(objects.get("o")!).blocks.map((b) => b.kind)).toEqual(["text", "image"]);
  });
});

describe(".librenote restore", () => {
  it("adds no blank page when the first page had been deleted", async () => {
    const { fs, store, importer } = setup();
    const nb = await store.createNotebook({ title: "A", initialPageCount: 3 });
    await store.trashPage(nb.handle, nb.pages, nb.pages[0].id);
    const zip = await importer.exportLibreNoteArchive(fs, nb.handle.dirPath);
    const report = await importer.importFile(store, fs, "A.librenote", zip);
    const back = await store.loadNotebook(report.notebook.handle.dirPath);
    expect(back.pages.map((p) => p.id)).toEqual(nb.pages.map((p) => p.id));
    expect(back.warnings).toEqual([]);
  });
});

describe("Markdown and LaTeX", () => {
  it("does not let a formula mark swallow the document", () => {
    const { blocks } = markdownToBlocks("Intro\n\n$$E=mc^2$$.\n\n# Two\n\n\\[Draft\\] agenda\n\n$$ alone\n\ntail");
    expect(blocks[1]).toEqual({ kind: "math", latex: "E=mc^2." });
    expect(blocks).toHaveLength(3);
    const rest = blocks[2].kind === "text" ? blocks[2].paras.map((p) => p.runs.map((r) => r.text).join("")) : [];
    expect(rest).toEqual(["Two", "[Draft] agenda", "$$ alone", "tail"]);
    expect(markdownToBlocks("\\[\na+b\n\\] after").blocks).toMatchObject([{ kind: "math", latex: "a+b" }, { kind: "text" }]);
    expect(markdownToBlocks("$$a$$ where a is big").blocks).toMatchObject([{ kind: "math", latex: "a" }, { kind: "text" }]);
  });

  it("keeps links, long data pictures and headings as before", () => {
    const { blocks } = markdownToBlocks(`## C sharp ##\n\n[site](https://e.org "t") ![](data:image/png;base64,${"A".repeat(9000)}) end`);
    const paras = blocks[0].kind === "text" ? blocks[0].paras : [];
    expect(paras[0].runs[0].text).toBe("C sharp");
    expect(paras[1].runs[0]).toMatchObject({ text: "site", underline: true });
    expect(paras[1].runs.at(-1)!.text.trim()).toBe("end");
  });

  it("keeps % inside verbatim, \\verb and \\url", () => {
    const { blocks } = latexToBlocks(
      '\\begin{document}\n\\begin{verbatim}\nprintf("%d\\n", n); % kept\n\\end{verbatim}\nSee \\verb|a%b$| and \\url{http://e.org/a%20b} here. % gone\n\\end{document}',
    );
    const all = JSON.stringify(blocks);
    expect(all).toContain('printf(\\"%d\\\\n\\", n); % kept');
    expect(all).toContain("a%b$");
    expect(all).toContain("a%20b");
    expect(all).not.toContain("gone");
  });
});

describe("Word", () => {
  it("imports text boxes, footnotes and endnotes, and reports what it cannot", async () => {
    const note = (kind: string, text: string) =>
      strToU8(`<w:${kind}s><w:${kind} w:type="separator" w:id="0"/><w:${kind} w:id="1"><w:p><w:r><w:${kind}Ref/></w:r><w:r><w:t xml:space="preserve"> ${text}</w:t></w:r></w:p></w:${kind}></w:${kind}s>`);
    const box = (t: string) => `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:txbxContent></wps:txbx>`;
    const body = `<w:p><w:r><w:t>Body</w:t></w:r><w:r><mc:AlternateContent><mc:Choice><w:drawing>${box("Boxed")}</w:drawing></mc:Choice><mc:Fallback><w:pict>${box("Boxed")}</w:pict></mc:Fallback></mc:AlternateContent></w:r><w:r><w:footnoteReference w:id="1"/></w:r><w:r><w:endnoteReference w:id="1"/></w:r></w:p>`;
    const { pages, notes } = await run(
      "f.docx",
      docx(body, {
        "word/footnotes.xml": note("footnote", "Foot text"),
        "word/endnotes.xml": note("endnote", "End text"),
        "word/comments.xml": strToU8('<w:comments><w:comment w:id="0"/></w:comments>'),
        "word/header1.xml": strToU8("<w:hdr><w:p><w:r><w:t>Head</w:t></w:r></w:p></w:hdr>"),
      }),
    );
    expect(words(pages)).toBe("Body[1][e1]\nBoxed\nFootnotes\n[1] Foot text\nEndnotes\n[e1] End text");
    expect(notes).toMatch(/1 comment\(s\)/);
    expect(notes).toMatch(/headers and footers/);
  });
});

describe("Word fallbacks", () => {
  it("takes the fallback picture of a drawing whose preferred form has none, and OLE previews", async () => {
    const body = `<w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing><c:chart/></w:drawing></mc:Choice><mc:Fallback><w:pict><v:imagedata r:id="r1"/></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p><w:p><w:r><w:object><v:imagedata r:id="r2"/></w:object></w:r></w:p>`;
    const rels = '<Relationships><Relationship Id="r1" Target="media/a.png"/><Relationship Id="r2" Target="media/b.png"/></Relationships>';
    const { pages, notes } = await run("o.docx", docx(body, { "word/_rels/document.xml.rels": strToU8(rels), "word/media/a.png": png(5, 5), "word/media/b.png": png(6, 6) }));
    expect(images(pages)).toHaveLength(2);
    expect(notes).not.toMatch(/chart/);
  });
});

describe("OpenDocument", () => {
  it("converts StarMath", () => {
    expect(starMathToLatex("x = {-b +- sqrt{b^2 - 4ac}} over {2a}")).toBe("x = \\frac{- b \\pm \\sqrt{b^{2} - 4 ac}}{2 a}");
    expect(starMathToLatex("sum from{i=1} to n i^2")).toBe("\\sum_{i = 1}^{n} i^{2}");
    expect(starMathToLatex("int from 0 to infinity e^-x dx")).toBe("\\int_{0}^{\\infty} e^{-x} dx");
    expect(starMathToLatex("%alpha_1 + %GAMMA <= nroot 3 x")).toBe("\\alpha_{1} + \\Gamma \\leq \\sqrt[3]{x}");
    expect(starMathToLatex("left ( matrix{a # b ## c # d} right )")).toBe("\\left(\\begin{matrix}a & b \\\\ c & d\\end{matrix}\\right)");
    for (const unknown of ["binom n k", "a csup b", "{a", "a # b", "color red x"]) expect(starMathToLatex(unknown)).toBeNull();
  });

  it("keeps a formula's source when it cannot be converted", async () => {
    const math = (s: string) => strToU8(`<math><semantics><mrow/><annotation encoding="StarMath 5.0">${s}</annotation></semantics></math>`);
    const frame = (n: number) => `<text:p><draw:frame><draw:object xlink:href="./Object ${n}"/></draw:frame></text:p>`;
    const { pages, notes } = await run(
      "m.odt",
      odf("text", `<office:text>${frame(1)}${frame(2)}</office:text>`, { "Object 1/content.xml": math("a over b"), "Object 2/content.xml": math("binom n k") }),
    );
    expect(texts(pages).map((t) => t.latex ?? t.content)).toEqual(["\\frac{a}{b}", "binom n k"]);
    expect(notes).toMatch(/1 formula\(s\)/);
  });

  it("keeps pictures in table cells and in groups", async () => {
    const frame = (f: string) => `<draw:frame><draw:image xlink:href="Pictures/${f}.png"/></draw:frame>`;
    const body = `<office:text><table:table><table:table-row><table:table-cell><text:p>A${frame("a")}</text:p></table:table-cell></table:table-row></table:table><text:p><draw:g>${frame("b")}<draw:g>${frame("c")}</draw:g></draw:g></text:p></office:text>`;
    const { pages } = await run("t.odt", odf("text", body, { "Pictures/a.png": png(10, 10), "Pictures/b.png": png(11, 11), "Pictures/c.png": png(12, 12) }));
    expect(images(pages)).toHaveLength(3);
  });

  it("turns free-form paths into ink and reports speaker notes", async () => {
    const body = `<office:presentation><draw:page><draw:path svg:x="10pt" svg:y="20pt" svg:width="100pt" svg:height="50pt" svg:viewBox="0 0 1000 500" svg:d="M0 0c250 500 750 500 1000 0l0 500"/><presentation:notes><draw:frame><draw:text-box><text:p>say this</text:p></draw:text-box></draw:frame></presentation:notes></draw:page></office:presentation>`;
    const { pages, notes } = await run("d.odp", odf("presentation", body));
    const [stroke] = pages[0].strokes;
    expect(stroke.points[0]).toMatchObject({ x: 10, y: 20 });
    expect(stroke.points.at(-1)).toMatchObject({ x: 110, y: 70 });
    expect(notes).toMatch(/Speaker notes on 1/);
  });

  it("says how many spreadsheet rows were left out", async () => {
    const row = '<table:table-row><table:table-cell><text:p>x</text:p></table:table-cell></table:table-row>';
    const { notes } = await run("s.ods", odf("spreadsheet", `<office:spreadsheet><table:table>${row.repeat(5003)}</table:table></office:spreadsheet>`));
    expect(notes).toMatch(/3 row\(s\)/);
  });
});

describe("HTML", () => {
  it("keeps table pictures and lists nested directly in lists, and counts remote pictures", () => {
    const lost = { pictures: 0, drawings: 0 };
    const html = '<body><table><tr><td>a<img src="p.png"></td></tr></table><ul><li>one</li><ul><li>two</li></ul></ul><img src="https://e.org/x.png" alt="a>b"><p>after</p></body>';
    const blocks = htmlToBlocks(parseHtml(html), "c.xhtml", { "p.png": png(1, 1) }, lost);
    expect(blocks.map((b) => b.kind)).toEqual(["text", "image", "text"]);
    const paras = blocks[2].kind === "text" ? blocks[2].paras : [];
    expect(paras.map((p) => p.runs[0].text)).toEqual(["one", "two", "after"]);
    expect(paras[1].indent).toBe(1);
    expect(lost.pictures).toBe(1);
  });
});

describe("Xournal++", () => {
  const stroke = '<stroke tool="pen" color="black" width="1">1 1 2 2</stroke>';

  it("reports a cut-off file", async () => {
    const xml = `<xournal><page width="600" height="800"><background type="solid"/><layer>${stroke}</layer></page><page width="600" height="800"><layer>${stroke}`;
    const { report, notes } = await run("cut.xopp", gzipSync(strToU8(xml)));
    expect(report.importedEditableStrokeCount).toBe(1);
    expect(notes).toMatch(/1 page\(s\) and 0 stroke\(s\) could not be read/);
    expect(report.preservation).toBe("partial");
  });
});

describe("hostile input stays linear", () => {
  // Each of these took from seconds to hours before; the bound is generous for a slow machine
  const quick = async (work: () => unknown) => {
    const start = Date.now();
    await work();
    expect(Date.now() - start).toBeLessThan(4000);
  };

  it("unclosed tags in Xournal++, HTML and property lists", async () => {
    for (const unit of ["<page>", "<page ", "<background "]) {
      await quick(() => run("x.xopp", gzipSync(strToU8(`<xournal><page></page>${unit.repeat(200000)}`))).catch(() => {}));
    }
    await quick(() => run("y.xopp", gzipSync(strToU8(`<xournal><page>${"<stroke>".repeat(200000)}<background ${"<background ".repeat(100000)}</page>`))));
    for (const unit of ["<br ", '<img a="', "<br '"]) await quick(() => parseHtml(`<p>${unit.repeat(200000)}`));
    await quick(() => expect(() => parseXmlPlist("<a ".repeat(200000))).toThrow());
  }, 30000);

  it("unclosed Markdown constructs", async () => {
    for (const unit of ["[", "**a ", "![", "![](", "[a](", "~~a ", "<http://", "\\[x\n", "$$x "]) {
      await quick(() => markdownToBlocks(unit.repeat(Math.ceil(80000 / unit.length))));
    }
    await quick(() => markdownToBlocks(`# a${" ".repeat(100000)}b`));
    await quick(() => markdownToBlocks(`---\ntitle: a${" ".repeat(100000)}b\n---\n|x\n${" ".repeat(100000)}x`));
  }, 30000);
});

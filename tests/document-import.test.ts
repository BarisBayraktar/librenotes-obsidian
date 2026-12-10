import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { ArchiveImporter } from "../src/import/ArchiveImporter";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import { markdownToBlocks } from "../src/import/MarkdownImport";
import { latexToBlocks } from "../src/import/LatexImport";
import { odfLength } from "../src/import/OdfImport";
import { parseXml, textContent } from "../src/import/XmlLite";
import { formatLatexForCanvas } from "../src/tools/ScientificCalculator";
import type { PageData } from "../src/types/notebook";
import type { TextElement } from "../src/types/elements";

async function importBytes(name: string, bytes: Uint8Array) {
  const fs = new InMemoryFileSystemAdapter();
  const store = new NotebookStore(fs, "Notebooks");
  const report = await new ArchiveImporter().importFile(store, fs, name, bytes);
  const reloaded = await store.loadNotebook(report.notebook.handle.dirPath);
  return { report, pages: reloaded.pages, fs, dir: report.notebook.handle.dirPath };
}

function texts(pages: PageData[]): TextElement[] {
  return pages.flatMap((p) => p.elements.filter((e): e is TextElement => e.type === "text"));
}

function paraTexts(pages: PageData[]): { style?: string; list?: string; text: string; bold?: boolean; italic?: boolean }[] {
  return texts(pages)
    .filter((t) => t.latex === undefined)
    .flatMap((t) => t.paragraphs ?? [])
    .map((p) => ({ style: p.style, list: p.list, text: p.runs.map((r) => r.text).join(""), bold: p.runs[0]?.bold, italic: p.runs.some((r) => r.italic) }));
}

const PNG_1X1 = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

describe("LaTeX math formatting", () => {
  it("renders common math readably", () => {
    expect(formatLatexForCanvas("\\Omega_{\\rm tot}=1.07509")).toBe("Ωₜₒₜ=1.07509");
    expect(formatLatexForCanvas("x^2 + y^2 = r^2")).toBe("x² + y² = r²");
    expect(formatLatexForCanvas("\\frac{\\ddot a}{a}")).toBe("ä/a");
    expect(formatLatexForCanvas("\\frac{1}{1+x}")).toBe("1/(1+x)");
    expect(formatLatexForCanvas("0.9^\\circ")).toBe("0.9°");
    expect(formatLatexForCanvas("\\sqrt{\\frac{1}{2}}")).toBe("√(1/2)");
    expect(formatLatexForCanvas("E = mc^2 \\\\ F = ma")).toBe("E = mc²\nF = ma");
    expect(formatLatexForCanvas("\\boxed{z=9}")).toBe("[ z=9 ]");
  });
});

describe("Markdown import", () => {
  it("reads headings, lists, tasks, quotes, code, tables and math", () => {
    const { blocks, title } = markdownToBlocks(
      [
        "---",
        "title: Lecture 3",
        "---",
        "# Heading",
        "Some **bold** and *italic* text with $E=mc^2$ inline.",
        "",
        "- one",
        "  - nested",
        "1. first",
        "- [x] done",
        "- [ ] todo",
        "> quoted",
        "```js",
        "let x = 1;",
        "```",
        "| a | b |",
        "|---|---|",
        "| 1 | 2 |",
        "$$",
        "\\int_0^1 x\\,dx",
        "$$",
      ].join("\n"),
    );
    expect(title).toBe("Lecture 3");
    const paras = blocks.flatMap((b) => (b.kind === "text" ? b.paras : []));
    expect(paras[0]).toMatchObject({ style: "h1" });
    const line = paras[1].runs;
    expect(line.find((r) => r.text === "bold")?.bold).toBe(true);
    expect(line.find((r) => r.text === "italic")?.italic).toBe(true);
    expect(line.some((r) => r.text === "E=mc²")).toBe(true);
    expect(paras.find((p) => p.runs[0]?.text === "nested")).toMatchObject({ list: "bullet", indent: 1 });
    expect(paras.find((p) => p.runs[0]?.text === "first")).toMatchObject({ list: "number" });
    expect(paras.find((p) => p.runs[0]?.text === "done")).toMatchObject({ list: "check", checked: true });
    expect(paras.find((p) => p.runs[0]?.text === "quoted")).toMatchObject({ style: "quote" });
    expect(paras.find((p) => p.runs[0]?.text === "let x = 1;")).toMatchObject({ style: "code" });
    expect(paras.some((p) => p.runs[0]?.text === "1\t2")).toBe(true);
    expect(blocks.some((b) => b.kind === "math" && b.latex.includes("\\int_0^1"))).toBe(true);
  });

  it("flows a long note over several pages instead of truncating it", async () => {
    const md = Array.from({ length: 120 }, (_, i) => `## Section ${i}\n\n${"Lorem ipsum dolor sit amet. ".repeat(12)}`).join("\n\n");
    const { report, pages } = await importBytes("Long.md", strToU8(md));
    expect(report.detectedFormat).toBe("markdown");
    expect(pages.length).toBeGreaterThan(5);
    const all = paraTexts(pages).map((p) => p.text).join("\n");
    expect(all).toContain("Section 0");
    expect(all).toContain("Section 119");
    for (const p of pages) for (const t of texts([p])) expect(t.y + t.height).toBeLessThanOrEqual(p.height);
  });
});

describe("LaTeX import", () => {
  it("reads title, sections, lists, display math and tables", async () => {
    const tex = String.raw`\documentclass{article}
\title{Problem Set 2}\author{A. Student}\date{}
\begin{document}
\maketitle
\section*{Kinematics --- basics}
We use $v = \frac{dx}{dt}$ and \textbf{Newton's} law. % a comment
\[ F = ma \]
\begin{itemize}
  \item first point
  \begin{enumerate}\item nested\end{enumerate}
\end{itemize}
\begin{align}
  a &= b \\ c &= d
\end{align}
\begin{tabular}{|l|r|}\hline x & 1 \\ y & 2 \\ \hline\end{tabular}
\newpage
\subsection{Next}
Done.
\end{document}`;
    const { report, pages } = await importBytes("ps2.tex", strToU8(tex));
    expect(report.detectedFormat).toBe("latex");
    expect(report.notebook.handle.metadata.title).toBe("Problem Set 2");
    const paras = paraTexts(pages);
    expect(paras[0]).toMatchObject({ style: "title", text: "Problem Set 2" });
    expect(paras.find((p) => p.style === "h1")?.text).toBe("Kinematics — basics");
    const body = paras.find((p) => p.text.startsWith("We use"))!;
    expect(body.text).toContain("v = dx/dt");
    expect(body.text).not.toContain("comment");
    expect(paras.find((p) => p.text === "first point")).toMatchObject({ list: "bullet" });
    expect(paras.find((p) => p.text === "nested")).toMatchObject({ list: "number" });
    expect(paras.some((p) => p.text === "x\t1")).toBe(true);
    const maths = texts(pages).filter((t) => t.latex !== undefined).map((t) => t.latex);
    expect(maths).toContain("F = ma");
    expect(maths.some((m) => m!.includes("a &= b"))).toBe(true);
    // \newpage starts a new page with the next section on it
    expect(pages[pages.length - 1].elements.some((e) => e.type === "text" && (e as TextElement).content.includes("Next"))).toBe(true);
    expect(latexToBlocks("\\section{A}\nText").blocks.length).toBe(1);
  });
});

describe("OpenDocument import", () => {
  const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
  const pkg = (mime: string, content: string, styles = "", extra: Record<string, Uint8Array> = {}) =>
    zipSync({
      mimetype: strToU8(mime),
      "content.xml": strToU8(`<?xml version="1.0"?><office:document-content ${ns}>${content}</office:document-content>`),
      "styles.xml": strToU8(`<?xml version="1.0"?><office:document-styles ${ns}>${styles}</office:document-styles>`),
      ...extra,
    });

  it("converts lengths", () => {
    expect(odfLength("1in")).toBe(72);
    expect(odfLength("2.54cm")).toBeCloseTo(72);
    expect(odfLength("10mm")).toBeCloseTo(28.35, 1);
    expect(odfLength("12pt")).toBe(12);
    expect(Number.isNaN(odfLength("auto"))).toBe(true);
  });

  it("reads Writer text with headings, styled runs, lists, tables and page breaks", async () => {
    const content = `<office:automatic-styles>
      <style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
      <style:style style:name="P9" style:family="paragraph"><style:paragraph-properties fo:break-before="page"/></style:style>
      <text:list-style style:name="L1"><text:list-level-style-number text:level="1"/></text:list-style>
    </office:automatic-styles>
    <office:body><office:text>
      <text:h text:outline-level="1">Chapter</text:h>
      <text:p>Plain <text:span text:style-name="T1">bold</text:span><text:s text:c="2"/>end</text:p>
      <text:list text:style-name="L1"><text:list-item><text:p>Step one</text:p></text:list-item></text:list>
      <text:list><text:list-item><text:p>Dot</text:p></text:list-item></text:list>
      <table:table><table:table-row><table:table-cell><text:p>A</text:p></table:table-cell><table:table-cell><text:p>B</text:p></table:table-cell></table:table-row></table:table>
      <text:p text:style-name="P9">After break</text:p>
    </office:text></office:body>`;
    const { report, pages } = await importBytes("notes.odt", pkg("application/vnd.oasis.opendocument.text", content));
    expect(report.detectedFormat).toBe("opendocument");
    const paras = paraTexts(pages);
    expect(paras[0]).toMatchObject({ style: "h1", text: "Chapter" });
    expect(paras[1].text).toBe("Plain bold  end");
    expect(paras.find((p) => p.text === "Step one")).toMatchObject({ list: "number" });
    expect(paras.find((p) => p.text === "Dot")).toMatchObject({ list: "bullet" });
    expect(paras.some((p) => p.text === "A\tB")).toBe(true);
    expect(pages).toHaveLength(2);
    expect(paraTexts([pages[1]])[0].text).toBe("After break");
  });

  it("keeps slides at their size with positioned text, pictures, shapes and background", async () => {
    const styles = `<office:styles><draw:fill-image draw:name="img1" xlink:href="Pictures/a.png"/></office:styles>
      <office:automatic-styles><style:page-layout style:name="PM1"><style:page-layout-properties fo:page-width="10in" fo:page-height="5in"/></style:page-layout></office:automatic-styles>
      <office:master-styles><style:master-page style:name="M" style:page-layout-name="PM1"/></office:master-styles>`;
    const content = `<office:automatic-styles>
      <style:style style:name="dp1" style:family="drawing-page"><style:drawing-page-properties draw:fill="solid" draw:fill-color="#102030"/></style:style>
      <style:style style:name="g1" style:family="graphic"><style:graphic-properties draw:fill="solid" draw:fill-color="#ff0000" svg:stroke-color="#00ff00"/></style:style>
      <style:style style:name="g2" style:family="graphic"><style:graphic-properties draw:fill="bitmap" draw:fill-image-name="img1" draw:stroke="none"/></style:style>
      <style:style style:name="t1" style:family="text"><style:text-properties fo:font-size="0.5in" fo:color="#ffffff"/></style:style>
    </office:automatic-styles>
    <office:body><office:presentation><draw:page draw:name="Welcome" draw:style-name="dp1" draw:master-page-name="M">
      <draw:frame svg:x="1in" svg:y="1in" svg:width="8in" svg:height="1in"><draw:text-box><text:p><text:span text:style-name="t1">Hello slides</text:span></text:p></draw:text-box></draw:frame>
      <draw:frame svg:x="0in" svg:y="3in" svg:width="2in" svg:height="1in"><draw:image xlink:href="Pictures/a.png"/></draw:frame>
      <draw:custom-shape draw:style-name="g2" svg:width="2in" svg:height="2in" draw:transform="translate(-1in -1in) rotate(1.5707963) translate(5in 2.5in)"><draw:enhanced-geometry draw:type="non-primitive"/></draw:custom-shape>
      <draw:ellipse draw:style-name="g1" svg:x="7in" svg:y="3in" svg:width="1in" svg:height="1in"/>
      <draw:frame presentation:placeholder="true" svg:x="0in" svg:y="0in" svg:width="1in" svg:height="1in"><draw:text-box/></draw:frame>
    </draw:page></office:presentation></office:body>`;
    const { pages } = await importBytes("talk.odp", pkg("application/vnd.oasis.opendocument.presentation", content, styles, { "Pictures/a.png": PNG_1X1 }));
    expect(pages).toHaveLength(1);
    const p = pages[0];
    expect(p.width).toBe(720);
    expect(p.height).toBe(360);
    expect(p.template.customPaperColor).toBe("#102030");
    expect(p.bookmark?.title).toBe("Welcome");
    const t = texts(pages)[0];
    expect(t).toMatchObject({ x: 72, y: 72, width: 576, fontSize: 36, color: "#ffffff" });
    const images = p.elements.filter((e) => e.type === "image");
    expect(images).toHaveLength(2);
    // The picture-filled shape is centred on (5in, 2.5in) and turned a quarter turn
    const filled = images[1];
    expect(filled.x + filled.width / 2).toBeCloseTo(360, 0);
    expect(filled.y + filled.height / 2).toBeCloseTo(180, 0);
    expect(Math.abs(filled.rotation)).toBeCloseTo(Math.PI / 2, 2);
    const ellipse = p.elements.find((e) => e.type === "shape");
    expect(ellipse).toMatchObject({ shapeKind: "ellipse", fillColor: "#ff0000", strokeColor: "#00ff00" });
  });

  it("turns each spreadsheet sheet into a table", async () => {
    const content = `<office:body><office:spreadsheet><table:table table:name="Grades">
      <table:table-row><table:table-cell><text:p>Name</text:p></table:table-cell><table:table-cell><text:p>Score</text:p></table:table-cell></table:table-row>
      <table:table-row><table:table-cell><text:p>Ada</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2"><text:p>9</text:p></table:table-cell></table:table-row>
      <table:table-row table:number-rows-repeated="1000"><table:table-cell/></table:table-row>
    </table:table></office:spreadsheet></office:body>`;
    const { pages } = await importBytes("grades.ods", pkg("application/vnd.oasis.opendocument.spreadsheet", content));
    const paras = paraTexts(pages).map((p) => p.text);
    expect(paras).toEqual(["Grades", "Name\tScore", "Ada\t9\t9"]);
  });
});

describe("Word and EPUB import", () => {
  it("reads a .docx with headings, lists, formatting, pictures and page breaks", async () => {
    const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
    const doc = `<w:document ${w}><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Intro</w:t></w:r></w:p>
      <w:p><w:r><w:t xml:space="preserve">Normal </w:t></w:r><w:r><w:rPr><w:b/><w:color w:val="FF0000"/></w:rPr><w:t>red bold</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Bullet</w:t></w:r></w:p>
      <w:p><w:r><w:drawing><wp:inline><wp:extent cx="1270000" cy="635000"/><a:graphic><a:graphicData><a:blip r:embed="rId5"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>
      <w:p><w:r><w:br w:type="page"/></w:r></w:p>
      <w:p><w:r><w:t>Page two</w:t></w:r></w:p>
    </w:body></w:document>`;
    const styles = `<w:styles ${w}><w:style w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`;
    const numbering = `<w:numbering ${w}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
    const rels = `<Relationships><Relationship Id="rId5" Target="media/pic.png"/></Relationships>`;
    const bytes = zipSync({
      "[Content_Types].xml": strToU8("<Types/>"),
      "word/document.xml": strToU8(doc),
      "word/styles.xml": strToU8(styles),
      "word/numbering.xml": strToU8(numbering),
      "word/_rels/document.xml.rels": strToU8(rels),
      "word/media/pic.png": PNG_1X1,
    });
    const { report, pages } = await importBytes("essay.docx", bytes);
    expect(report.detectedFormat).toBe("docx");
    const paras = paraTexts(pages);
    expect(paras[0]).toMatchObject({ style: "h1", text: "Intro" });
    const runs = texts(pages)[0].paragraphs![1].runs;
    expect(runs[1]).toMatchObject({ text: "red bold", bold: true, color: "#ff0000" });
    expect(paras.find((p) => p.text === "Bullet")).toMatchObject({ list: "bullet" });
    const img = pages[0].elements.find((e) => e.type === "image")!;
    expect(img.width).toBeCloseTo(100);
    expect(img.height).toBeCloseTo(50);
    expect(pages).toHaveLength(2);
  });

  it("reads an EPUB's chapters in spine order, each on its own page", async () => {
    const opf = `<package><metadata><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">My Book</dc:title></metadata>
      <manifest><item id="c2" href="text/c2.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="text/c1.xhtml" media-type="application/xhtml+xml"/><item id="img" href="images/p.png" media-type="image/png"/></manifest>
      <spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`;
    const chapter = (n: number, extra = "") =>
      strToU8(`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title><style>p{}</style></head><body><h1>Chapter ${n}</h1><p>Text <i>here</i>&nbsp;now.</p>${extra}</body></html>`);
    const bytes = zipSync({
      mimetype: strToU8("application/epub+zip"),
      "META-INF/container.xml": strToU8(`<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`),
      "OEBPS/content.opf": strToU8(opf),
      "OEBPS/text/c1.xhtml": chapter(1, `<p><img src="../images/p.png" alt="p"/></p><ul><li>item</li></ul>`),
      "OEBPS/text/c2.xhtml": chapter(2),
      "OEBPS/images/p.png": PNG_1X1,
    });
    const { report, pages } = await importBytes("book.epub", bytes);
    expect(report.detectedFormat).toBe("epub");
    expect(report.notebook.handle.metadata.title).toBe("My Book");
    expect(pages).toHaveLength(2);
    expect(pages[0].bookmark?.title).toBe("Chapter 1");
    expect(pages[1].bookmark?.title).toBe("Chapter 2");
    const paras = paraTexts([pages[0]]);
    expect(paras[1]).toMatchObject({ text: "Text here now.", italic: true });
    expect(paras.find((p) => p.text === "item")).toMatchObject({ list: "bullet" });
    expect(pages[0].elements.some((e) => e.type === "image")).toBe(true);
  });
});

describe("XML reader", () => {
  it("parses entities and CDATA and never expands DTD entities", () => {
    const root = parseXml(`<?xml version="1.0"?><!DOCTYPE x [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><a b="&amp;&#x41;">t&lt;<![CDATA[<raw>]]>&xxe;</a>`);
    expect(root.attrs.b).toBe("&A");
    expect(textContent(root)).toBe("t<<raw>&xxe;");
  });
});

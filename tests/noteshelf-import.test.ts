import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import { zipSync, strToU8 } from "fflate";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import { ArchiveImporter } from "../src/import/ArchiveImporter";
import { parsePlist } from "../src/import/PlistParser";
import { resolvePdfLinkTargetPageIndex } from "../src/pdf/PdfMacroParser";
import { readFileSync } from "node:fs";
import { readSqliteTable } from "../src/import/SqliteReader";
import { convertNoteshelfAnnotations } from "../src/import/NoteshelfAnnotations";

/** Synthetic annotation database (Noteshelf 3 schema) generated with Python's sqlite3. */
const ANNOTATION_DB = Uint8Array.from(
  atob(readFileSync(new URL("./fixtures/noteshelf-annotations.db.b64", import.meta.url), "utf8")),
  (c) => c.charCodeAt(0),
);

/** PDF with `pageCount` pages; page 1 gets a tab link that jumps to page `linkTo`. */
async function makePdf(pageCount: number, linkTo?: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const pages = Array.from({ length: pageCount }, () => doc.addPage([612, 792]));
  if (linkTo) {
    const ctx = doc.context;
    const annot = ctx.register(
      ctx.obj({
        Type: PDFName.of("Annot"),
        Subtype: PDFName.of("Link"),
        Rect: [560, 600, 612, 700],
        A: ctx.obj({ S: PDFName.of("GoTo"), D: ctx.obj([pages[linkTo - 1].ref, PDFName.of("Fit")]) }),
      }),
    );
    pages[0].node.set(PDFName.of("Annots"), ctx.obj([annot]));
  }
  return doc.save();
}

function documentPlist(pages: { pdf: string; index: number; bookmark?: string }[]): string {
  const entries = pages
    .map(
      (p) => `<dict>
        <key>uuid</key><string>${p.pdf}-${p.index}</string>
        <key>associatedPDFFileName</key><string>${p.pdf}</string>
        <key>associatedPageIndex</key><integer>${p.index}</integer>
        <key>rotationAngle</key><integer>0</integer>
        <key>isBookmarked</key>${p.bookmark ? "<true/>" : "<false/>"}
        <key>bookmarkTitle</key><string>${p.bookmark ?? ""}</string>
        <key>bookmarkColor</key><string>C69C3C</string>
      </dict>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>documents</key><dict/>
  <key>pages</key><array>${entries}</array>
  <key>deletedPages</key><array/>
</dict></plist>`;
}

describe("Noteshelf 3 import", () => {
  it("imports pages in Document.plist order from .ns_pdf files with working tab links", async () => {
    const root = "Lecture.ns3_a/";
    const pdfA = await makePdf(3, 3); // A#1 has a tab jumping to A#3
    const pdfB = await makePdf(1);
    const archive = zipSync({
      [`${root}Templates/AAAA.ns_pdf`]: pdfA,
      [`${root}Templates/BBBB.ns_pdf`]: pdfB,
      [`${root}Templates/UNUSED.ns_pdf`]: await makePdf(1),
      [`${root}Document.plist`]: strToU8(
        documentPlist([
          { pdf: "BBBB.ns_pdf", index: 1, bookmark: "Start here" },
          { pdf: "AAAA.ns_pdf", index: 1 },
          { pdf: "AAAA.ns_pdf", index: 2 },
          { pdf: "AAAA.ns_pdf", index: 3 },
          { pdf: "MISSING.ns_pdf", index: 1 },
        ]),
      ),
      [`${root}cover-shelf-image.png`]: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      [`${root}Annotations/`]: new Uint8Array(),
    });

    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const report = await new ArchiveImporter().importFile(store, fs, "Lecture.noteshelf", archive);
    const pages = report.notebook.pages;

    expect(report.detectedFormat).toBe("noteshelf-archive");
    expect(pages.map((p) => `${p.pdfBackground?.pdfPath.split("/").pop()}#${p.pdfBackground?.pdfPageNumber}`)).toEqual([
      "BBBB.pdf#1",
      "AAAA.pdf#1",
      "AAAA.pdf#2",
      "AAAA.pdf#3",
    ]);
    expect(report.preservation).toBe("partial"); // one page referenced a missing PDF
    expect(report.notes.join(" ")).toMatch(/1 page\(s\) referenced missing/);
    expect(pages[0].bookmark?.title).toBe("Start here");
    expect(pages[0].bookmark?.color).toBe("#C69C3C");
    expect(report.notebook.handle.metadata.cover.customImageDataUrl).toMatch(/^data:image\/png;base64,iVBORw0KGgo/);

    // The tab on AAAA#1 must land on AAAA#3 (4th notebook page), not on another PDF's page 3
    const tab = pages[1].pdfLinks?.[0];
    expect(tab?.action.kind).toBe("goto");
    if (tab?.action.kind === "goto") {
      const idx = resolvePdfLinkTargetPageIndex(pages, tab.action.pdfPageNumber, pages[1].pdfBackground?.pdfPath);
      expect(idx).toBe(3);
    }

    const reloaded = await store.loadNotebook(report.notebook.handle.dirPath);
    expect(reloaded.pages).toHaveLength(4);
    expect(reloaded.pages[1].pdfLinks).toHaveLength(1);
  });
});

describe("Property list parser", () => {
  it("reads XML plists with entities, nesting and scalar types", () => {
    const v = parsePlist(
      strToU8(`<?xml version="1.0"?><plist version="1.0"><dict>
        <key>name</key><string>A &amp; B</string><key>n</key><integer>-7</integer>
        <key>r</key><real>2.5</real><key>ok</key><true/><key>list</key><array><string>x</string><dict/></array>
        <key>blob</key><data>AQID</data></dict></plist>`),
    ) as Record<string, unknown>;
    expect(v.name).toBe("A & B");
    expect(v.n).toBe(-7);
    expect(v.r).toBe(2.5);
    expect(v.ok).toBe(true);
    expect(v.list).toEqual(["x", {}]);
    expect(Array.from(v.blob as Uint8Array)).toEqual([1, 2, 3]);
  });

  it("reads binary plists written by Python's plistlib", () => {
    // plistlib.dumps({'pages': [{...}, {'n': -2, 'r': 1.5, 't': True, 'u': 'Ünï'}], 'count': 3}, fmt=FMT_BINARY)
    const b64 =
      "YnBsaXN0MDDSAQIDBFVjb3VudFVwYWdlcxADogUQ1QYHCAkKCwwNDg9fEBVhc3NvY2lhdGVkUERGRmlsZU5hbWVfEBNhc3NvY2lhdGVkUGFnZUluZGV4XWJvb2ttYXJrQ29sb3JdYm9va21hcmtUaXRsZVxpc0Jvb2ttYXJrZWRYQi5uc19wZGYQAVZDNjlDM0NVU3RhcnQJ1BESExQVFg8XUW5RclF0UXUT//////////4jP/gAAAAAAABjANwAbgDvCA0TGRseKUFXZXOAiYuSmJmipKaoqrO8AAAAAAAAAQEAAAAAAAAAGAAAAAAAAAAAAAAAAAAAAMM=";
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const v = parsePlist(bytes) as { count: number; pages: Record<string, unknown>[] };
    expect(v.count).toBe(3);
    expect(v.pages[0]).toEqual({
      associatedPDFFileName: "B.ns_pdf",
      associatedPageIndex: 1,
      bookmarkColor: "C69C3C",
      bookmarkTitle: "Start",
      isBookmarked: true,
    });
    expect(v.pages[1]).toEqual({ n: -2, r: 1.5, t: true, u: "Ünï" });
  });

  it("rejects malformed and absurdly nested input", () => {
    expect(() => parsePlist(strToU8("<plist></plist>"))).toThrow(/Empty/);
    const deep = "<array>".repeat(100) + "</array>".repeat(100);
    expect(() => parsePlist(strToU8(`<plist>${deep}</plist>`))).toThrow(/too deep/);
  });
});

describe("Noteshelf handwriting (annotation databases)", () => {
  it("reads SQLite rows including blobs that spill onto overflow pages", () => {
    const rows = readSqliteTable(ANNOTATION_DB, "annotation");
    expect(rows.map((r) => r.id)).toEqual(["s28", "s16", "rect", "ell", "txt", "img-1", "stk"]);
    const blob = rows[0].stroke_segments_v3;
    expect(blob instanceof Uint8Array ? blob.length : 0).toBe(80 * 28);
    expect(rows[4].nonAttrText).toBe("Hello\nWorld");
  });

  it("converts strokes, shapes, text, images and stickers to LibreNotes content", async () => {
    const saved: string[] = [];
    const conv = await convertNoteshelfAnnotations(
      ANNOTATION_DB,
      0.5,
      (id) => (id === "img-1" ? { name: "img-1.png", data: new Uint8Array([0x89, 0x50]) } : id === "sticky 2" ? { name: "sticky 2.pdf", data: new Uint8Array([0x25]) } : undefined),
      async (name) => {
        saved.push(name);
        return `attachments/${name}`;
      },
      async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    );
    const [s28, s16, rect, ell] = conv.strokes;
    // 28-byte segments: 81 points, per-segment thickness 6 × scale 0.5
    expect(s28.points).toHaveLength(81);
    expect(s28.points[0]).toMatchObject({ x: 50, y: 100 });
    expect(s28.style.width).toBeCloseTo(3);
    expect(s28.style.color).toBe("#800000");
    // 16-byte points: strokeWidth 2 × 1.5 × 0.5
    expect(s16.points).toHaveLength(5);
    expect(s16.style.width).toBeCloseTo(1.5);
    expect(s16.style.color).toBe("#680094");
    // Rectangle is closed back to its first corner
    expect(rect.points).toHaveLength(5);
    expect(rect.points[4]).toMatchObject({ x: 250, y: 50 });
    // Ellipse is expanded from its two corner points
    expect(ell.points.length).toBeGreaterThan(40);
    const text = conv.elements.find((e) => e.type === "text");
    expect(text && text.type === "text" ? [text.content, text.fontSize, text.color] : null).toEqual(["Hello\nWorld", 10, "#336699"]);
    const images = conv.elements.filter((e) => e.type === "image");
    expect(images).toHaveLength(2); // picture + rasterized sticker
    expect(saved).toEqual(["img-1.png", "sticky 2.png"]);
    expect(conv.stickersPlaced).toBe(1);
    expect(conv.stickers).toBe(0);
  });

  it("imports Noteshelf handwriting onto the matching pages", async () => {
    const root = "Course.ns3_a/";
    const pdf = await makePdf(2);
    const plist = documentPlist([
      { pdf: "P.ns_pdf", index: 1 },
      { pdf: "P.ns_pdf", index: 2 },
    ]).replace("<string>P.ns_pdf-2</string>", "<string>PAGE-TWO</string>");
    const archive = zipSync({
      [`${root}Templates/P.ns_pdf`]: pdf,
      [`${root}Document.plist`]: strToU8(plist.replace(/<key>associatedPDFFileName<\/key>/g, '<key>pdfKitPageRect</key><string>{{0.0, 0.0}}, {1200.0, 1552.9412}}</string><key>associatedPDFFileName</key>')),
      [`${root}Annotations/PAGE-TWO`]: ANNOTATION_DB,
      [`${root}Resources/img-1.png`]: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const report = await new ArchiveImporter().importFile(store, fs, "Course.noteshelf", archive);
    const [p1, p2] = report.notebook.pages;
    expect(p1.strokes).toHaveLength(0);
    expect(p2.strokes).toHaveLength(4);
    // Noteshelf units (1200 wide) → PDF points (612 wide)
    expect(p2.strokes[0].points[0].x).toBeCloseTo(100 * (612 / 1200));
    expect(report.importedEditableStrokeCount).toBe(4);
    expect(report.notes.join(" ")).toMatch(/sticker/); // no PDF renderer in tests
    const reloaded = await store.loadNotebook(report.notebook.handle.dirPath);
    expect(reloaded.pages[1].strokes).toHaveLength(4);
  });
});

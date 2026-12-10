import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import { zipSync, strToU8 } from "fflate";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import { ArchiveImporter } from "../src/import/ArchiveImporter";
import { parsePlist } from "../src/import/PlistParser";
import { resolvePdfLinkTargetPageIndex } from "../src/pdf/PdfMacroParser";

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

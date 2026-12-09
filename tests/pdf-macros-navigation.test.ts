/*
 * LibreNotes for Obsidian — PDF Interactive Navigation Macros, Links, Widgets & Outlines Tests
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from "vitest";
import { PDFDocument, PDFHexString, PDFName, PDFString } from "pdf-lib";
import {
  extractPdfMacrosFromDocument,
  hitTestPdfLinks,
  resolvePdfLinkTargetPageIndex,
} from "../src/pdf/PdfMacroParser";
import { PdfImporter } from "../src/pdf/PdfImporter";
import { PdfExporter } from "../src/pdf/PdfExporter";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import { parsePageData, serializePageData } from "../src/notebook/FormatSchema";
import { GestureEngine } from "../src/canvas/GestureEngine";
import { Viewport } from "../src/canvas/Viewport";
import { StylusInputManager } from "../src/ink/StylusInputManager";
import { DEFAULT_SETTINGS } from "../src/types/settings";

/**
 * Builds a realistic interactive PDF with:
 * - Right-edge planner/coursepack divider tabs (`/Link` + `/GoTo` with `/XYZ` coordinates)
 * - Direct `/Dest` named destination (`/Catalog /Names /Dests` name tree)
 * - Navigation macro buttons (`/Link` + `/Named` -> `/NextPage`, `/GoBack`)
 * - Pushbutton `/Widget` with `/AA /U` -> `/GoTo`
 * - Safe `/URI` link (`https://classics.mit.edu/...`) AND malicious `javascript:` link (must be blocked!)
 * - Hierarchical `/Outlines` bookmark tree (Chapter 1 -> Section 1.1, Chapter 2)
 */
async function buildInteractiveMacroPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;

  // 4 letter-size pages (612 x 792)
  const p1 = doc.addPage([612, 792]);
  const p2 = doc.addPage([612, 792]);
  const p3 = doc.addPage([612, 792]);
  const p4 = doc.addPage([612, 792]);

  // Named destination tree: /Catalog -> /Names -> /Dests -> /Names ["ch3", [p3.ref, /FitH, 600]]
  const destsTree = ctx.obj({
    Names: [PDFString.of("ch3"), ctx.obj([p3.ref, PDFName.of("FitH"), 600])],
  });
  doc.catalog.set(PDFName.of("Names"), ctx.obj({ Dests: destsTree }));

  // Page 1 annotations:
  // 1. Right-edge divider tab jumping to Page 3 (/GoTo + /XYZ)
  const tabToP3 = ctx.register(
    ctx.obj({
      Type: PDFName.of("Annot"),
      Subtype: PDFName.of("Link"),
      Rect: [550, 700, 612, 792], // top-right in PDF bottom-left space -> top-left Y: 0..92
      A: ctx.obj({
        S: PDFName.of("GoTo"),
        D: ctx.obj([p3.ref, PDFName.of("XYZ"), 40, 720, 0]),
      }),
    }),
  );

  // 2. Direct /Dest using Named Destination ("ch3")
  const namedDestLink = ctx.register(
    ctx.obj({
      Type: PDFName.of("Annot"),
      Subtype: PDFName.of("Link"),
      Rect: [60, 600, 220, 630],
      Dest: PDFString.of("ch3"),
    }),
  );

  // 3. /Named macro action (/NextPage)
  const nextPageBtn = ctx.register(
    ctx.obj({
      Type: PDFName.of("Annot"),
      Subtype: PDFName.of("Link"),
      Rect: [500, 20, 540, 50],
      Contents: PDFString.of("Next Slide"),
      A: ctx.obj({
        S: PDFName.of("Named"),
        N: PDFName.of("NextPage"),
      }),
    }),
  );

  // 4. Interactive /Widget pushbutton with /AA /U -> /GoTo Page 4
  const widgetBtn = ctx.register(
    ctx.obj({
      Type: PDFName.of("Annot"),
      Subtype: PDFName.of("Widget"),
      FT: PDFName.of("Btn"),
      T: PDFString.of("JumpAppendix"),
      Rect: [100, 100, 240, 130],
      AA: ctx.obj({
        U: ctx.obj({
          S: PDFName.of("GoTo"),
          D: ctx.obj([p4.ref, PDFName.of("Fit")]),
        }),
      }),
    }),
  );

  // 5. Safe HTTPS /URI link
  const safeUriLink = ctx.register(
    ctx.obj({
      Type: PDFName.of("Annot"),
      Subtype: PDFName.of("Link"),
      Rect: [60, 500, 260, 520],
      A: ctx.obj({
        S: PDFName.of("URI"),
        URI: PDFString.of("https://classics.mit.edu/Browse/index-Aristotle.html"),
      }),
    }),
  );

  // 6. Malicious javascript: /URI link (MUST be rejected for security!)
  const unsafeUriLink = ctx.register(
    ctx.obj({
      Type: PDFName.of("Annot"),
      Subtype: PDFName.of("Link"),
      Rect: [60, 450, 260, 470],
      A: ctx.obj({
        S: PDFName.of("URI"),
        URI: PDFString.of("javascript:alert('xss')"),
      }),
    }),
  );

  p1.node.set(
    PDFName.of("Annots"),
    ctx.obj([tabToP3, namedDestLink, nextPageBtn, widgetBtn, safeUriLink, unsafeUriLink]),
  );

  // Page 2: /GoBack macro button
  const goBackBtn = ctx.register(
    ctx.obj({
      Type: PDFName.of("Annot"),
      Subtype: PDFName.of("Link"),
      Rect: [20, 20, 80, 50],
      A: ctx.obj({
        S: PDFName.of("Named"),
        N: PDFName.of("GoBack"),
      }),
    }),
  );
  p2.node.set(PDFName.of("Annots"), ctx.obj([goBackBtn]));

  // Hierarchical /Outlines (Chapter 1 -> Section 1.1, Chapter 2) using UTF-16BE PDFHexString
  const sec11Dict = ctx.obj({
    Title: PDFHexString.fromText("Section 1.1 — Aristotle"),
    Dest: ctx.obj([p2.ref, PDFName.of("Fit")]),
  });
  const sec11Ref = ctx.register(sec11Dict);

  const ch2Dict = ctx.obj({
    Title: PDFHexString.fromText("Chapter 2 — Metaphysics"),
    A: ctx.obj({ S: PDFName.of("GoTo"), D: PDFString.of("ch3") }),
  });
  const ch2Ref = ctx.register(ch2Dict);

  const ch1Dict = ctx.obj({
    Title: PDFHexString.fromText("Chapter 1 — Overview"),
    Dest: ctx.obj([p1.ref, PDFName.of("Fit")]),
    First: sec11Ref,
    Last: sec11Ref,
    Next: ch2Ref,
  });
  const ch1Ref = ctx.register(ch1Dict);

  const outlinesRef = ctx.register(
    ctx.obj({
      Type: PDFName.of("Outlines"),
      First: ch1Ref,
      Last: ch2Ref,
      Count: 3,
    }),
  );
  doc.catalog.set(PDFName.of("Outlines"), outlinesRef);

  return doc.save();
}

describe("PDF Interactive Navigation Macros, Links, Widgets & Outlines", () => {
  it("extracts GoTo tabs, Named Destinations, Named actions, Widgets, safe URIs, and Outlines while blocking XSS URIs", async () => {
    const pdfBytes = await buildInteractiveMacroPdf();
    const doc = await PDFDocument.load(pdfBytes);
    const extracted = extractPdfMacrosFromDocument(doc);

    // 5 valid links on page 1 (malicious javascript: URI blocked!) + 1 on page 2 = 6 total
    expect(extracted.stats.totalLinks).toBe(6);
    expect(extracted.stats.gotoLinks).toBe(3); // tabToP3 + namedDestLink + widgetBtn
    expect(extracted.stats.namedLinks).toBe(2); // NextPage + GoBack
    expect(extracted.stats.uriLinks).toBe(1); // Only the safe HTTPS link
    expect(extracted.stats.widgetLinks).toBe(1);
    expect(extracted.stats.outlineItems).toBe(3);

    const p1Links = extracted.linksByPage.get(1)!;
    expect(p1Links).toHaveLength(5);

    // Verify top-right divider tab coordinate flip: PDF [550, 700, 612, 792] -> Canvas Y [0, 92]
    const tab = hitTestPdfLinks(p1Links, { x: 580, y: 40 });
    expect(tab).not.toBeNull();
    expect(tab!.action.kind).toBe("goto");
    if (tab!.action.kind === "goto") {
      expect(tab!.action.pdfPageNumber).toBe(3);
      expect(tab!.action.destX).toBe(40);
      expect(tab!.action.destY).toBe(72); // 792 - 720
    }

    // Verify Named Destination ("ch3") resolved to page 3 with FitH destY = 792 - 600 = 192
    const namedDest = hitTestPdfLinks(p1Links, { x: 120, y: 175 });
    expect(namedDest).not.toBeNull();
    expect(namedDest!.action).toMatchObject({
      kind: "goto",
      pdfPageNumber: 3,
      destY: 192,
      namedDest: "ch3",
    });

    // Verify /Named NextPage macro button
    const nextBtn = hitTestPdfLinks(p1Links, { x: 520, y: 760 });
    expect(nextBtn?.label).toBe("Next Slide");
    expect(nextBtn?.action).toEqual({ kind: "named", action: "NextPage" });

    // Verify /Widget pushbutton with /AA /U
    const widget = hitTestPdfLinks(p1Links, { x: 150, y: 675 });
    expect(widget?.sourceSubtype).toBe("Widget");
    expect(widget?.label).toBe("JumpAppendix");
    expect(widget?.action).toMatchObject({ kind: "goto", pdfPageNumber: 4 });

    // Verify safe HTTPS URI preserved and javascript: URI completely absent
    expect(p1Links.some((l) => l.action.kind === "uri" && l.action.uri.includes("classics.mit.edu"))).toBe(true);
    expect(p1Links.some((l) => l.action.kind === "uri" && l.action.uri.includes("javascript"))).toBe(false);

    // Verify hierarchical Outlines
    expect(extracted.outline).toHaveLength(2);
    expect(extracted.outline[0].title).toBe("Chapter 1 — Overview");
    expect(extracted.outline[0].pdfPageNumber).toBe(1);
    expect(extracted.outline[0].children[0].title).toBe("Section 1.1 — Aristotle");
    expect(extracted.outline[0].children[0].pdfPageNumber).toBe(2);
    expect(extracted.outline[1].title).toBe("Chapter 2 — Metaphysics");
    expect(extracted.outline[1].pdfPageNumber).toBe(3);
  });

  it("preserves PDF navigation macros across import, blank page insertion, .ink serialization, and PDF export", async () => {
    const pdfBytes = await buildInteractiveMacroPdf();
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const importer = new PdfImporter();

    const imported = await importer.importPdfAsNewNotebook(store, pdfBytes, "PHI 314.pdf");
    expect(imported.pages).toHaveLength(4);
    expect(imported.pages[0].pdfLinks).toHaveLength(5);
    expect(imported.handle.metadata.pdfOutline).toHaveLength(2);

    // Insert 2 blank handwritten scratch pages right after Page 1!
    await store.addPage(imported.handle, imported.pages, { insertIndex: 1 });
    await store.addPage(imported.handle, imported.pages, { insertIndex: 2 });
    expect(imported.pages).toHaveLength(6);

    // Dynamic target resolution: Tab targeting original PDF Page 3 MUST now resolve to index 4 (5th page)!
    const resolvedIdx = resolvePdfLinkTargetPageIndex(
      imported.pages,
      3,
      imported.pages[0].pdfBackground?.pdfPath,
    );
    expect(resolvedIdx).toBe(4);
    expect(imported.pages[resolvedIdx!].pdfBackground?.pdfPageNumber).toBe(3);

    // .ink JSON round-trip preserves pdfLinks + valid checksum
    const rawInk = serializePageData(imported.pages[0]);
    const parsed = parsePageData(rawInk);
    expect(parsed.checksumValid).toBe(true);
    expect(parsed.data.pdfLinks).toHaveLength(5);

    // Export annotated notebook (with the 2 inserted blank pages) back to PDF and verify links survive & remap!
    const exporter = new PdfExporter();
    const exportedBytes = await exporter.exportNotebookToPdf(
      fs,
      imported.handle.dirPath,
      imported.handle.metadata,
      imported.pages,
      imported.index,
    );
    const exportedDoc = await PDFDocument.load(exportedBytes);
    expect(exportedDoc.getPageCount()).toBe(6);

    const reExtracted = extractPdfMacrosFromDocument(exportedDoc);
    const exportedP1Links = reExtracted.linksByPage.get(1)!;
    expect(exportedP1Links.length).toBeGreaterThanOrEqual(4);
    // The divider tab targeting original PDF page 3 must now point to exported PDF page 5 (after 2 inserted blank pages)!
    const exportedTab = hitTestPdfLinks(exportedP1Links, { x: 580, y: 40 });
    expect(exportedTab?.action).toMatchObject({ kind: "goto", pdfPageNumber: 5 });
  });

  it("claims single-finger taps on interactive PDF tabs/links cleanly without triggering double-tap zoom", () => {
    const viewport = new Viewport();
    const stylus = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    let singleTapHits = 0;
    let doubleTapCount = 0;

    const gestures = new GestureEngine(viewport, stylus, {
      onViewportChanged: () => {},
      onTwoFingerUndo: () => {},
      onThreeFingerRedo: () => {},
      onDoubleTapZoom: () => {
        doubleTapCount++;
      },
      onSingleTap: () => {
        singleTapHits++;
        return true; // claimed by PDF link hotspot!
      },
    });

    const tapInput = {
      pointerId: 11,
      pointerType: "touch" as const,
      clientX: 580,
      clientY: 40,
      pressure: 0.5,
      tiltX: 0,
      tiltY: 0,
      twist: 0,
      width: 10,
      height: 10,
      button: 0,
      buttons: 1,
      isPrimary: true,
      timeStamp: 1000,
    };

    gestures.onTouchDown(tapInput, 1000);
    gestures.onTouchUp({ ...tapInput, buttons: 0 }, 1080);
    gestures.onTouchDown(tapInput, 1180);
    gestures.onTouchUp({ ...tapInput, buttons: 0 }, 1240);

    expect(singleTapHits).toBe(2);
    expect(doubleTapCount).toBe(0);
  });
});

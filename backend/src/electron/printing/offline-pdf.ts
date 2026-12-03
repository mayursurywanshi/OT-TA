import type { WebContents } from "electron";

export function generateOfflinePdf(contents: Pick<WebContents, "printToPDF">) {
  return contents.printToPDF({
    landscape: true,
    pageSize: "A4",
    preferCSSPageSize: true,
    scale: 1,
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    displayHeaderFooter: false,
    printBackground: true,
  });
}

// Sanity-check the supported Chromium/Skia output envelope before accepting it.
export function matchesGeneratedPdf(bytes: Buffer, pages: number) {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < 100 ||
    !/^%PDF-\d\.\d[\r\n]/.test(bytes.toString("latin1", 0, 12))
  )
    return false;
  const footer = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(
    bytes.toString("latin1", Math.max(0, bytes.length - 256)),
  );
  if (!footer) return false;
  const offset = Number(footer[1]);
  if (
    !Number.isSafeInteger(offset) ||
    offset < 9 ||
    offset >= bytes.length ||
    bytes.toString("latin1", offset, offset + 4) !== "xref"
  )
    return false;
  const document = bytes.toString("latin1");
  const pageObjects = [
    ...document.matchAll(
      /(?:^|\n)\d+ 0 obj\s*<<\/Type \/Page\b(?!s)([\s\S]*?)endobj/g,
    ),
  ];
  return (
    pageObjects.length === pages &&
    pageObjects.every(([, body]) => {
      const bounds = /\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/.exec(body ?? "");
      return (
        bounds !== null &&
        Math.abs(Number(bounds[1]) - 841.89) <= 1 &&
        Math.abs(Number(bounds[2]) - 595.28) <= 1
      );
    })
  );
}

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PrintedDocumentsPage } from "./printed-documents-page.js";

function renderPage() {
  return renderToStaticMarkup(
    createElement(PrintedDocumentsPage, {
      connection: { status: "connected", retry: vi.fn() },
      openPreview: vi.fn(),
    }),
  );
}

describe("Printed Documents", () => {
  it("shows an honest desktop-only state and retains the linked preview action", () => {
    const markup = renderPage();
    expect(markup).toContain(">Printed Documents</h1>");
    expect(markup).toContain(">Saved Documents</h2>");
    expect(markup).toContain(
      "Saved PDF history is available in the desktop app.",
    );
    expect(markup).toContain(">Go to Print Preview</button>");
    expect(markup).not.toMatch(/>Delete<|>View<|>Reprint</);
  });
  it("disables browser filters, refresh and recovery operations", () => {
    const markup = renderPage();
    expect(markup).toContain(">Filter Documents</h2>");
    expect(markup.match(/<input[^>]*disabled[^>]*>/g)).toHaveLength(3);
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Apply Filters<\/button>/);
    expect(markup).toMatch(
      /<button[^>]*disabled[^>]*>Review Unindexed Files<\/button>/,
    );
  });
});

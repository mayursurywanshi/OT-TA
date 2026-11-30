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
  it("renders the saved-document empty state and linked preview action", () => {
    const markup = renderPage();
    expect(markup).toContain(">Printed Documents</h1>");
    expect(markup).toContain(">Filter Documents</h2>");
    expect(markup).toContain(">Saved Documents</h2>");
    expect(markup).toContain(">No printed documents yet</h3>");
    expect(markup).toContain(
      "Your generated OT register documents will appear here",
    );
    expect(markup).toContain(">Go to Print Preview</button>");
    expect(markup).toContain("Backend connected.");
    expect(markup).toContain(
      "PDF generation, document storage and reprinting will be available during Day 6.",
    );
    expect(markup).not.toMatch(/<table|<li\b|>Open PDF<|>Reprint<|>Delete</);
  });

  it("genuinely disables all six filters and explains their availability", () => {
    const markup = renderPage();
    expect(markup.match(/<select[^>]*disabled[^>]*>/g)).toHaveLength(2);
    expect(
      markup.match(/<input[^>]*disabled[^>]*placeholder="DD\/MM\/YYYY"[^>]*>/g),
    ).toHaveLength(2);
    for (const text of [
      "Month",
      "Year",
      "From Date",
      "To Date",
      "All months",
      "All years",
    ])
      expect(markup).toContain(text);
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Apply Filters<\/button>/);
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Reset<\/button>/);
    expect(markup).toContain('aria-describedby="document-filters-note"');
    expect(markup).toContain(
      "Document filtering will become available when PDF generation and document storage are enabled.",
    );
  });
});

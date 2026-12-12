import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import App from "../../App.js";
import { ConnectionFeedback } from "../../components/common/connection-feedback.js";

describe("main dashboard", () => {
  it("opens with personalised welcome, OT, reserved TA, and health diagnostics", () => {
    const markup = renderToStaticMarkup(createElement(App));
    expect(markup).toContain('src="/assets/indian-railways-logo.png"');
    expect(markup).toMatch(/<h1[^>]*>Welcome Rangnath Maruthi<\/h1>/);
    expect(markup).toContain("Select a module to continue.");
    expect(markup).toContain("Overtime Allowance");
    expect(markup).toContain("Travelling Allowance");
    expect(markup).toContain("Coming Soon");
    expect(markup.match(/<button[^>]*>/g)).toHaveLength(3);
    expect(markup).toContain(">Open OT</button>");
    expect(markup).toContain(">Health verification</button>");
    expect(markup).toContain("Checking backend connection");
    expect(markup).toMatch(
      /<header[^>]*>.*<\/header><main[^>]*>.*<\/main>.*<footer[^>]*>.*© Mayur R\. Suryawanshi 2026.*<\/footer>/,
    );
  });

  it("shows connection success only after a successful result", () => {
    const checking = renderToStaticMarkup(
      createElement(ConnectionFeedback, { status: "checking", retry() {} }),
    );
    const connected = renderToStaticMarkup(
      createElement(ConnectionFeedback, { status: "connected", retry() {} }),
    );
    const unavailable = renderToStaticMarkup(
      createElement(ConnectionFeedback, { status: "unavailable", retry() {} }),
    );
    expect(checking).not.toContain("Backend connected.");
    expect(connected).toContain("Backend connected.");
    expect(unavailable).toContain("Backend unavailable.");
    expect(unavailable).toContain(">Retry connection</button>");
    expect(unavailable).not.toContain("Backend connected.");
  });
});

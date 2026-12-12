import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import puppeteer, { type Browser, type HTTPRequest } from "puppeteer-core";
import type { webPrintSnapshot } from "../../../backend/src/modules/ot/printing/web-print-snapshot.js";

type Snapshot = ReturnType<typeof webPrintSnapshot>;
const renderOrigin = "https://otta-print.invalid";
const assetPath = /^\/assets\/[\w-]+\.(?:css|js)$/;
const maxPages = 32;
export const maxHostedPdfBytes = 4_500_000;

export class PrintLayoutRejected extends Error {}

function matchesLayout(pdf: Buffer, pages: number) {
  const text = pdf.toString("latin1");
  const objects = [
    ...text.matchAll(/\b\d+ 0 obj\s*<<\/Type \/Page\b([\s\S]*?)endobj/g),
  ];
  return (
    text.startsWith("%PDF-") &&
    /%%EOF\s*$/.test(text) &&
    pdf.length >= 100 &&
    pdf.length <= maxHostedPdfBytes &&
    objects.length === pages &&
    objects.every(([, object]) => {
      const box = /\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/.exec(object ?? "");
      return (
        box !== null &&
        Math.abs(Number(box[1]) - 841.89) <= 1 &&
        Math.abs(Number(box[2]) - 595.28) <= 1
      );
    })
  );
}

async function approvedAsset(directory: string, path: string) {
  const filename = join(directory, path);
  if (!(await lstat(filename)).isFile()) throw Error("Invalid print asset.");
  return readFile(filename);
}

export async function renderHostedPdf(
  input: Snapshot,
  runtime: {
    executablePath: string;
    args?: readonly string[];
    directory: string;
  },
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const id = input.snapshot.record.id;
  const printUrl =
    renderOrigin + `/?otta-print=${id}&snapshot=${input.fingerprint}`;
  const snapshotUrl =
    renderOrigin + `/api/ot/registers/${id}/web-print-snapshot`;
  const html = await approvedAsset(runtime.directory, "index.html");
  const snapshot = JSON.stringify(input);
  // Chromium receives only its runtime and font configuration.
  const env = Object.fromEntries(
    [
      "PATH",
      "HOME",
      "TMPDIR",
      "LD_LIBRARY_PATH",
      "FONTCONFIG_PATH",
      "XDG_CACHE_HOME",
    ].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])),
  );
  let browser: Browser | undefined;
  try {
    browser = await puppeteer.launch({
      executablePath: runtime.executablePath,
      headless: "shell",
      pipe: true,
      env,
      args: [
        ...(runtime.args ?? []),
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-sync",
        "--no-proxy-server",
        "--host-resolver-rules=MAP * ~NOTFOUND",
      ],
      timeout: 10_000,
      protocolTimeout: 10_000,
      signal,
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 900 });
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    async function serve(request: HTTPRequest) {
      const url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== renderOrigin) {
        await request.abort();
        return;
      }
      if (url.href === printUrl && request.isNavigationRequest()) {
        await request.respond({
          status: 200,
          contentType: "text/html; charset=utf-8",
          headers: {
            "content-security-policy":
              "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
          },
          body: html,
        });
      } else if (
        url.href === snapshotUrl &&
        request.resourceType() === "fetch"
      ) {
        await request.respond({
          status: 200,
          contentType: "application/json",
          body: snapshot,
        });
      } else if (!url.search && assetPath.test(url.pathname)) {
        await request.respond({
          status: 200,
          contentType: url.pathname.endsWith(".js")
            ? "text/javascript"
            : "text/css",
          body: await approvedAsset(runtime.directory, url.pathname),
        });
      } else {
        await request.abort();
      }
    }
    page.on("request", (request) => {
      void serve(request).catch(() => request.abort().catch(() => {}));
    });

    await page.goto(printUrl, { waitUntil: "domcontentloaded", timeout: 8000 });
    await page.waitForFunction(
      () => {
        const state =
          document.querySelector<HTMLElement>("[data-web-print]")?.dataset
            .webPrint;
        return (
          state === "invalid" ||
          (state === "ready" && document.fonts.status === "loaded")
        );
      },
      { timeout: 8000, signal },
    );
    const pages = await page.evaluate(() =>
      document.querySelector<HTMLElement>("[data-web-print]")?.dataset
        .webPrint === "ready"
        ? document.querySelectorAll(".otta-print-sheet").length
        : 0,
    );
    if (pages < 1 || pages > maxPages) throw new PrintLayoutRejected();
    const pdf = Buffer.from(
      await page.pdf({
        preferCSSPageSize: true,
        landscape: true,
        printBackground: true,
        displayHeaderFooter: false,
        scale: 1,
        timeout: 8000,
      }),
    );
    if (!matchesLayout(pdf, pages)) throw new PrintLayoutRejected();
    return { pdf, pages };
  } finally {
    if (browser) {
      const child = browser.process();
      // A stuck CDP shutdown must not keep the render process alive.
      const timer = setTimeout(() => child?.kill("SIGKILL"), 1000);
      try {
        await browser.close();
      } finally {
        clearTimeout(timer);
      }
    }
  }
}

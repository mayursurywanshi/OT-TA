import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";

function matchesGeneratedPdf(bytes: Buffer, pages: number) {
  const pdf = bytes.toString("latin1");
  const pageObjects = [
    ...pdf.matchAll(/\b\d+ 0 obj\s*<<\/Type \/Page\b([\s\S]*?)endobj/g),
  ];
  return (
    pdf.startsWith("%PDF-") &&
    /%%EOF\s*$/.test(pdf) &&
    pageObjects.length === pages &&
    pageObjects.every(([, body]) => {
      const box = /\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/.exec(body ?? "");
      return (
        box &&
        Math.abs(Number(box[1]) - 841.89) <= 1 &&
        Math.abs(Number(box[2]) - 595.28) <= 1
      );
    })
  );
}

export function localChrome() {
  return [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    ...[process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]
      .filter((path): path is string => Boolean(path))
      .map((path) =>
        join(path, "Google", "Chrome", "Application", "chrome.exe"),
      ),
  ].find((path) => existsSync(path));
}

type Reply = {
  id?: number;
  error?: object;
  result?: Record<string, unknown>;
};

function chromeCommands(
  input: Writable,
  output: Readable,
  signal: AbortSignal,
) {
  const pending = new Map<number, (reply: Reply) => void>();
  let sequence = 0;
  let buffer = "";
  output.setEncoding("utf8").on("data", (chunk: string) => {
    buffer += chunk;
    let end = buffer.indexOf("\0");
    while (end >= 0) {
      const message = JSON.parse(buffer.slice(0, end)) as Reply;
      buffer = buffer.slice(end + 1);
      if (message.id !== undefined) pending.get(message.id)?.(message);
      end = buffer.indexOf("\0");
    }
  });
  // Closing Chrome can interrupt an outstanding pipe write.
  input.on("error", () => {});
  return (
    method: string,
    params: object = {},
    sessionId?: string,
  ): Promise<Record<string, unknown>> => {
    signal.throwIfAborted();
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      function cleanup() {
        pending.delete(id);
        signal.removeEventListener("abort", abort);
      }
      function abort() {
        cleanup();
        reject(new Error("Browser output ended before completion."));
      }
      pending.set(id, (reply) => {
        cleanup();
        if (reply.error || !reply.result)
          reject(new Error("Browser output failed."));
        else resolve(reply.result);
      });
      signal.addEventListener("abort", abort, { once: true });
      input.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  };
}

export async function generateWebPdf(
  chrome: string,
  url: string,
  cancelled: AbortSignal,
) {
  const profile = await mkdtemp(join(tmpdir(), "otta-web-print-"));
  const stopped = new AbortController();
  const signal = AbortSignal.any([
    cancelled,
    stopped.signal,
    AbortSignal.timeout(25_000),
  ]);
  const child = spawn(
    chrome,
    [
      "--headless",
      "--no-first-run",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] },
  );
  const closed = once(child, "close").catch(() => undefined);
  child.on("error", () => stopped.abort());
  child.on("close", () => stopped.abort());
  try {
    const command = chromeCommands(
      child.stdio[3] as Writable,
      child.stdio[4] as Readable,
      signal,
    );
    const { targetId } = await command("Target.createTarget", {
      url: "about:blank",
    });
    const { sessionId } = await command("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    if (typeof sessionId !== "string")
      throw new Error("Print target unavailable.");
    await command("Page.navigate", { url }, sessionId);

    let pages = 0;
    while (!pages) {
      const evaluation = await command(
        "Runtime.evaluate",
        {
          expression: `(() => {
          const status = document.querySelector("[data-web-print]")?.dataset.webPrint;
          if (status === "invalid" || status === "stale") return -1;
          return status === "ready" && document.fonts.status === "loaded"
            ? document.querySelectorAll(".otta-print-sheet").length : 0;
        })()`,
          returnByValue: true,
        },
        sessionId,
      );
      pages = (evaluation.result as { value?: number } | undefined)?.value ?? 0;
      if (pages < 0 || pages > 32)
        throw new Error("Register layout is not eligible for output.");
      if (!pages) await delay(75, undefined, { signal });
    }

    const { data } = await command(
      "Page.printToPDF",
      {
        landscape: true,
        preferCSSPageSize: true,
        printBackground: true,
        displayHeaderFooter: false,
        scale: 1,
        marginTop: 0,
        marginBottom: 0,
        marginLeft: 0,
        marginRight: 0,
      },
      sessionId,
    );
    if (typeof data !== "string" || data.length > 16_000_000)
      throw new Error("PDF output is invalid.");
    const pdf = Buffer.from(data, "base64");
    if (!matchesGeneratedPdf(pdf, pages))
      throw new Error("Unexpected PDF page count or dimensions.");
    return { pdf, pages };
  } finally {
    child.kill();
    await closed;
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

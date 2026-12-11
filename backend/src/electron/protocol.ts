import { readFile, realpath } from "node:fs/promises";
import { sep } from "node:path";
import { descendant } from "./storage.js";
import { posix, win32 } from "node:path";

const mimeTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "application/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".png", "image/png"],
]);
const csp =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

export function assetPath(url: string) {
  if (url === "otta://app/assets/indian-railways-logo.png")
    return "assets/indian-railways-logo.png";
  const match =
    /^otta:\/\/app\/(index\.html|assets\/[A-Za-z0-9_-]+\.(?:js|css))$/.exec(
      url,
    );
  return match?.[1];
}

export function printAssetUrl(url: string) {
  if (!url.startsWith("otta://print/")) return undefined;
  const asset = "otta://app/" + url.slice("otta://print/".length);
  return assetPath(asset) ? asset : undefined;
}

export async function serveAsset(root: string, request: Request) {
  const relative = assetPath(request.url);
  if (request.method !== "GET" || !relative)
    return new Response(null, { status: 404 });
  const path = sep === "\\" ? win32 : posix;
  try {
    const physicalRoot = await realpath(root);
    const expected = descendant(physicalRoot, relative, path);
    if ((await realpath(expected)) !== expected)
      return new Response(null, { status: 404 });
    const body = await readFile(expected);
    return new Response(body, {
      headers: {
        "Content-Type":
          mimeTypes.get(path.extname(relative)) ?? "application/octet-stream",
        "Content-Security-Policy": csp,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

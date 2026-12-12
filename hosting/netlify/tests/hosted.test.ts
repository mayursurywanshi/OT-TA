import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { renderHostedPdf } from "../backend/render-pdf.js";
import { handleHostedApi } from "../backend/api.js";
import { storeGeneratedPdf, type PdfStore } from "../backend/documents.js";
import {
  hostedTransaction,
  type DatabasePool,
} from "../backend/register-state.js";

const origin = "https://hosting.example.invalid";
const user = { email: "sole-user@example.invalid" };
const settings = { origin, email: user.email };

test("authorization fails before touching either storage service", async () => {
  const dependencies = {
    pool: () => {
      throw Error("Unexpected database access");
    },
    blobs: () => {
      throw Error("Unexpected blob access");
    },
  };
  for (const [url, identity, options] of [
    [origin + "/api/ot/registers", undefined, {}],
    [origin + "/api/ot/web-documents", { email: "other@example.invalid" }, {}],
    ["https://other.example.invalid/api/health", user, {}],
    [
      origin + "/api/ot/registers",
      user,
      { method: "POST", headers: { Origin: "https://other.example.invalid" } },
    ],
    [
      origin + "/api/health",
      user,
      { headers: { "sec-fetch-site": "cross-site" } },
    ],
    [
      origin + "/api/ot/web-documents",
      undefined,
      { headers: { "x-user-email": user.email } },
    ],
  ] as const) {
    assert.equal(
      (
        await handleHostedApi(
          new Request(url, options),
          identity,
          settings,
          dependencies,
        )
      ).status,
      403,
    );
  }
});

test("Postgres persists edited registers and duty rows, rolls back changes and indexes private PDFs", async () => {
  const directory = await mkdtemp(join(tmpdir(), "otta-hosted-pg-"));
  let pg = new PGlite(directory);
  const query: DatabasePool["query"] = (sql, values) => pg.query(sql, values);
  // PGlite has one native connection. The queue gives each transaction exclusive
  // use of that connection, while all SQL runs in the real PostgreSQL engine.
  let queue = Promise.resolve();
  const pool: DatabasePool = {
    query,
    async connect() {
      const previous = queue;
      let release!: () => void;
      queue = new Promise<void>((done) => {
        release = done;
      });
      await previous;
      return { query, release };
    },
  };
  const objects = new Map<string, ArrayBuffer>();
  const blobs: PdfStore = {
    async set(id, bytes) {
      if (objects.has(id)) return { modified: false };
      objects.set(id, bytes.slice(0));
      return { modified: true };
    },
    async get(id) {
      return objects.get(id)?.slice(0) ?? null;
    },
  };
  const chrome = process.env.OTTA_TEST_CHROME;
  const api = (path: string, method = "GET", body?: object) =>
    handleHostedApi(
      new Request(origin + "/api/ot" + path, {
        method,
        headers: {
          Origin: origin,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body && JSON.stringify(body),
      }),
      user,
      settings,
      {
        pool: () => pool,
        blobs: () => blobs,
        ...(chrome && {
          renderPdf: (snapshot, signal) =>
            renderHostedPdf(
              snapshot,
              {
                executablePath: chrome,
                directory: resolve("dist/hosted-web"),
              },
              signal,
            ).catch((error) => {
              console.error(error);
              throw error;
            }),
        }),
      },
    );
  const revision = async () =>
    Number(
      (await query("SELECT revision FROM otta_hosted.register_state")).rows[0]
        ?.revision,
    );

  try {
    await pg.exec(
      await readFile(
        new URL("../migrations/001-hosted-storage.sql", import.meta.url),
        "utf8",
      ),
    );
    const create = await api("/registers", "POST", {
      periodFrom: "2026-12-01",
      employeeName: "Synthetic Employee",
    });
    assert.equal(create.status, 201, await create.clone().text());
    const { id } = await create.json();
    const path = "/registers/" + id;
    assert.equal(
      (await api(path, "PATCH", { employeeName: "Synthetic Edited" })).status,
      200,
    );
    assert.equal(
      (
        await api(path + "/entries", "POST", {
          dutyType: "TRAIN_DUTY",
          dutyDate: "2026-12-03",
          trainNumber: "00042",
          fromStationCode: "AAA",
          toStationCode: "BBB",
          scheduledDepartureAt: "2026-12-03T23:20",
          actualDepartureAt: "2026-12-03T23:30",
          scheduledArrivalAt: "2026-12-05T00:10",
          actualArrivalAt: "2026-12-05T00:30",
        })
      ).status,
      201,
    );

    const committed = await revision();
    assert.equal(
      (await api(path, "PATCH", { periodFrom: "2026-12-10" })).status,
      409,
    );
    assert.equal(await revision(), committed);
    await assert.rejects(
      hostedTransaction(pool, async (client) => {
        await client.query(
          "UPDATE otta_hosted.register_state SET revision = 999",
        );
        throw Error("Synthetic rollback");
      }),
      /Synthetic rollback/,
    );
    assert.equal(await revision(), committed);

    await pg.close();
    pg = new PGlite(directory);
    const preview = await (await api(path + "/web-print-snapshot")).json();
    assert.equal(preview.snapshot.record.employee.name, "Synthetic Edited");
    assert.deepEqual(
      preview.snapshot.entries[0].rows.map(
        (row: { dutyDate: string }) => row.dutyDate,
      ),
      ["2026-12-03", "2026-12-04", "2026-12-05"],
    );
    assert.equal(
      preview.snapshot.entries[0].rows.at(-1).lateMemoState,
      "required",
    );

    const pdf = Buffer.from(
      "%PDF-1.4\n% " + "Synthetic ".repeat(12) + "\n%%EOF\n",
    );
    await assert.rejects(
      storeGeneratedPdf(pool, blobs, id, "a".repeat(64), pdf, 1),
      /Preview changed/,
    );
    const document = await storeGeneratedPdf(
      pool,
      blobs,
      id,
      preview.fingerprint,
      pdf,
      1,
    );
    const duplicate = await storeGeneratedPdf(
      pool,
      blobs,
      id,
      preview.fingerprint,
      pdf,
      1,
    );
    assert.match(duplicate.filename, /_002\.pdf$/);
    await assert.rejects(
      storeGeneratedPdf(
        pool,
        {
          ...blobs,
          async set() {
            throw Error("Synthetic blob failure");
          },
        },
        id,
        preview.fingerprint,
        pdf,
        1,
      ),
      /Synthetic blob failure/,
    );

    const list = await (await api("/web-documents?from=2026-12-01")).json();
    assert.equal(list.items.length, 2);
    assert.equal(list.items[0].integrity, "verified");
    assert.equal(
      (await (await api("/web-documents/review")).json()).files.length,
      1,
    );
    const downloaded = await api(
      "/web-documents/" + document.id + "?download=1",
    );
    assert.equal(downloaded.headers.get("content-type"), "application/pdf");
    assert.match(
      downloaded.headers.get("content-disposition") ?? "",
      /^attachment/,
    );
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), pdf);

    if (chrome) {
      for (const day of [1, 2, 6, 7, 8, 9, 10, 11, 12, 13, 14]) {
        const dutyDate = `2026-12-${String(day).padStart(2, "0")}`;
        const added = await api(path + "/entries", "POST", {
          dutyType: "TR",
          dutyDate,
        });
        assert.equal(added.status, 201, await added.clone().text());
      }
      const { fingerprint } = await (
        await api(path + "/web-print-snapshot")
      ).json();
      assert.equal(
        (await api(path + "/web-pdf", "POST", { fingerprint: "0".repeat(64) }))
          .status,
        412,
      );
      const started = performance.now();
      const generated = await api(path + "/web-pdf", "POST", { fingerprint });
      const milliseconds = Math.round(performance.now() - started);
      assert.equal(generated.status, 200);
      const bytes = Buffer.from(await generated.arrayBuffer());
      const saved = (await (await api("/web-documents")).json()).items.find(
        (item: { pages: number; bytes: number }) =>
          item.pages === 2 && item.bytes === bytes.length,
      );
      assert.equal(saved.integrity, "verified");
      assert.equal(
        generated.headers.get("content-disposition"),
        `attachment; filename="${saved.filename}"`,
      );
      const reopened = await api("/web-documents/" + saved.id);
      assert.deepEqual(Buffer.from(await reopened.arrayBuffer()), bytes);
      const {
        rows: [metadata],
      } = await query(
        "SELECT sha256 FROM otta_hosted.documents WHERE id = $1",
        [saved.id],
      );
      assert.equal(
        metadata?.sha256,
        createHash("sha256").update(bytes).digest("hex"),
      );
      console.log(
        `Hosted Save PDF: ${saved.pages} pages, ${bytes.length} bytes, ${milliseconds} ms`,
      );
      if (process.env.OTTA_TEST_PDF_OUTPUT)
        await writeFile(process.env.OTTA_TEST_PDF_OUTPUT, bytes, {
          mode: 0o600,
        });
    }

    objects.set(document.id, new Uint8Array(pdf.length).buffer);
    assert.equal((await api("/web-documents/" + document.id)).status, 404);
    assert.equal((await api(path, "DELETE")).status, 409);
    assert.equal((await api(path + "?confirm=true", "DELETE")).status, 204);
    assert.equal((await api(path)).status, 404);
    assert.equal((await api("/web-documents/" + duplicate.id)).status, 200);
  } finally {
    await pg.close();
    await rm(directory, { recursive: true, force: true });
  }
});

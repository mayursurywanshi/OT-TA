import { useEffect, useRef, useState } from "react";
import { Button, Paper, Stack, Typography } from "@mui/material";
import type {
  DocumentFilters as Filters,
  DocumentIntegrity,
  DocumentReview,
  PrintedDocument,
} from "../../../../../shared/types/ipc/printed-documents.js";
import {
  ConnectionFeedback,
  type ConnectionFeedbackProps,
} from "../../../components/common/connection-feedback.js";
import { PageHeading } from "../../../components/common/page-heading.js";
import {
  formatCivilDate,
  formatCivilDateTime,
} from "../../../utils/civil-format.js";
import { isWebPrintOrigin } from "../print-preview/web-print-output.js";
import {
  listWebDocuments,
  reviewWebDocuments,
  webDocumentsChannel,
  webDocumentUrl,
  type WebPrintedDocument,
} from "./web-document-api.js";
import { DocumentFilters } from "./document-filters.js";

const integrityLabels: Record<DocumentIntegrity, string> = {
  verified: "Verified",
  missing: "Missing PDF",
  modified: "Modified or corrupted PDF",
  incomplete: "Incomplete PDF",
  unsafe: "Unsafe file location",
  unavailable: "Storage unavailable",
};
const reviewLabels = {
  unindexed: "Unindexed PDF",
  abandoned: "Abandoned temporary file",
  unsafe: "Unsafe file",
};
type Listing = {
  items: (PrintedDocument | WebPrintedDocument)[];
  pages: number;
};
export function PrintedDocumentsPage({
  connection,
  openPreview,
}: {
  connection: ConnectionFeedbackProps;
  openPreview: () => void;
}) {
  const bridge = globalThis.window?.otTa?.documents;
  const web = !bridge && isWebPrintOrigin();
  const [query, setQuery] = useState<Filters>({});
  const [response, setResponse] = useState<{
    query: Filters;
    value?: Listing;
  }>();
  const [review, setReview] = useState<DocumentReview>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const listing = response?.query === query ? response.value : undefined;
  const loading = (!!bridge || web) && response?.query !== query;
  const page = Math.min(query.page ?? 1, listing?.pages ?? Infinity);
  useEffect(() => {
    if (!bridge && !web) return;
    let active = true;
    const request = bridge
      ? bridge
          .list(query)
          .then((result) => (result.ok ? result.data : undefined))
      : listWebDocuments(query);
    void request
      .then((value) => {
        if (active) setResponse({ query, value });
      })
      .catch(() => {
        if (active) setResponse({ query });
      });
    return () => {
      active = false;
    };
  }, [bridge, query, web]);

  useEffect(() => {
    if (!web || typeof BroadcastChannel !== "function") return;
    const channel = new BroadcastChannel(webDocumentsChannel);
    channel.onmessage = () =>
      setQuery((previous) => ({ ...previous, page: 1 }));
    return () => channel.close();
  }, [web]);

  async function action(run: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      await run();
    } catch {
      setMessage("The document operation could not be completed.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function refresh() {
    setReview(undefined);
    setQuery({ ...query });
  }
  return (
    <Stack spacing={2}>
      <PageHeading
        title="Printed Documents"
        description={
          web
            ? "Open or download PDFs saved in the web workspace."
            : "View saved OT register PDFs and verify their USB storage status."
        }
      />
      <DocumentFilters apply={setQuery} disabled={!bridge && !web} />
      <Paper component="section" variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={2}>
          <Typography component="h2" variant="h3">
            Saved Documents
          </Typography>
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ flexWrap: "wrap" }}
          >
            <Button onClick={openPreview}>Go to Print Preview</Button>
            <Button
              disabled={(!bridge && !web) || loading || busy}
              onClick={refresh}
            >
              Refresh
            </Button>
            {(!web || !loading) && (
              <Button
                disabled={(!bridge && !web) || busy}
                onClick={() =>
                  void action(async () => {
                    if (web) {
                      setReview(await reviewWebDocuments());
                      return;
                    }
                    const result = await bridge!.review();
                    if (result.ok) setReview(result.data);
                    else setMessage(result.error.message);
                  })
                }
              >
                Review Unindexed Files
              </Button>
            )}
          </Stack>
          {!bridge && !web && (
            <Typography>
              Saved PDF history is available in the desktop app.
            </Typography>
          )}
          {loading && (
            <Typography role="status">Loading saved documents…</Typography>
          )}
          {(bridge || web) && !loading && !listing && (
            <Typography role="alert">
              Saved documents could not be loaded. Use Refresh to retry.
            </Typography>
          )}
          {listing && !listing.items.length && (
            <Typography component="h3" variant="h4">
              {query.search || query.from || query.to
                ? "No matching documents"
                : "No printed documents yet"}
            </Typography>
          )}
          {!!listing?.items.length && (
            <>
              {listing.items.map((item) => (
                <Paper
                  component="article"
                  variant="outlined"
                  key={item.id}
                  sx={{ p: 2 }}
                >
                  <Typography
                    component="h3"
                    variant="h4"
                    sx={{ overflowWrap: "anywhere" }}
                  >
                    {item.filename}
                  </Typography>
                  {!("legacy" in item) ? (
                    <>
                      <Typography>
                        Register {item.registerId} ·{" "}
                        {formatCivilDate(item.from)} –{" "}
                        {formatCivilDate(item.to)}
                      </Typography>
                      <Typography>
                        {formatCivilDateTime(item.generatedAt.slice(0, 16))} UTC
                        · {item.pages} {item.pages === 1 ? "page" : "pages"} ·{" "}
                        {item.bytes.toLocaleString()} bytes
                      </Typography>
                      <Typography>{integrityLabels[item.integrity]}</Typography>
                      <Stack direction="row" spacing={1}>
                        <Button
                          disabled={busy || item.integrity !== "verified"}
                          onClick={() =>
                            void action(async () => {
                              const result = await bridge!.view(item.id);
                              if (!result.ok) {
                                setMessage(result.error.message);
                                refresh();
                              }
                            })
                          }
                        >
                          View
                        </Button>
                        <Button disabled>Reprint</Button>
                      </Stack>
                    </>
                  ) : (
                    <>
                      <Typography>
                        Register {item.registerId}
                        {item.from &&
                          item.to &&
                          ` · ${formatCivilDate(item.from)} – ${formatCivilDate(item.to)}`}
                      </Typography>
                      <Typography>
                        {formatCivilDateTime(item.generatedAt.slice(0, 16))} UTC
                        {item.pages !== null &&
                          ` · ${item.pages} ${item.pages === 1 ? "page" : "pages"}`}
                        · {item.bytes.toLocaleString()} bytes
                      </Typography>
                      <Typography>
                        {item.legacy && item.integrity === "verified"
                          ? "Earlier web PDF · saved checksum and duty period unavailable"
                          : integrityLabels[item.integrity]}
                      </Typography>
                      <Stack direction="row" spacing={1}>
                        <Button
                          component="a"
                          href={
                            item.integrity === "verified"
                              ? webDocumentUrl(item.id)
                              : undefined
                          }
                          disabled={item.integrity !== "verified"}
                          target="_blank"
                          rel="noopener"
                        >
                          View PDF
                        </Button>
                        <Button
                          component="a"
                          href={
                            item.integrity === "verified"
                              ? webDocumentUrl(item.id, true)
                              : undefined
                          }
                          disabled={item.integrity !== "verified"}
                          download
                        >
                          Download PDF
                        </Button>
                        <Button disabled>Reprint</Button>
                      </Stack>
                    </>
                  )}
                </Paper>
              ))}
              <Typography color="text.secondary">
                Reprint is deferred from this release.
              </Typography>
              {listing.pages > 1 && (
                <Stack direction="row" spacing={1}>
                  <Button
                    disabled={page <= 1}
                    onClick={() => setQuery({ ...query, page: page - 1 })}
                  >
                    Previous
                  </Button>
                  <Typography>
                    Page {page} of {listing.pages}
                  </Typography>
                  <Button
                    disabled={page >= listing.pages}
                    onClick={() => setQuery({ ...query, page: page + 1 })}
                  >
                    Next
                  </Button>
                </Stack>
              )}
            </>
          )}
          {message && <Typography role="alert">{message}</Typography>}
          {review && (
            <Paper component="section" variant="outlined" sx={{ p: 2 }}>
              <Typography component="h3" variant="h4">
                Recovery review
              </Typography>
              {review.storage === "unavailable" ? (
                <Typography>
                  {web
                    ? "Web document storage is unavailable."
                    : "USB storage is unavailable."}
                </Typography>
              ) : (
                <>
                  <Typography>
                    Review only. Unverified files cannot be opened or added to
                    history through this screen.
                  </Typography>
                  {!review.files.length ? (
                    <Typography>
                      No unindexed or temporary files found.
                    </Typography>
                  ) : (
                    <ul>
                      {review.files.map((file) => (
                        <li key={file.filename}>
                          {file.filename} · {reviewLabels[file.state]}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Paper>
          )}
        </Stack>
      </Paper>
      <ConnectionFeedback {...connection} />
    </Stack>
  );
}

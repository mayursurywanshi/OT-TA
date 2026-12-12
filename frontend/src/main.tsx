import { CssBaseline, ThemeProvider } from "@mui/material";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { IsolatedPrintDocument } from "./modules/ot/print-preview/isolated-print-document.js";
import { isWebPrintOrigin } from "./modules/ot/print-preview/web-print-output.js";
import App from "./App.js";
import "./styles/application.css";
import "./styles/web-theme.css";
import { theme } from "./styles/theme.js";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root.");

const desktop = location.href === "otta://app/index.html";
const isolated = location.href === "otta://print/index.html";
const params = new URLSearchParams(location.search);
const printId = Number(params.get("otta-print"));
const webPrint =
  isWebPrintOrigin() && Number.isSafeInteger(printId) && printId > 0;
if (desktop || (isWebPrintOrigin() && !webPrint))
  document.body.classList.add("otta-ui-theme");
if (desktop) document.body.classList.add("otta-desktop-ui");

const WebPrintDocument = lazy(async () => ({
  default: (await import("./modules/ot/print-preview/web-print-document.js"))
    .WebPrintDocument,
}));

createRoot(root).render(
  isolated ? (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <IsolatedPrintDocument />
    </ThemeProvider>
  ) : webPrint ? (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Suspense fallback={null}>
        <WebPrintDocument
          id={printId}
          dialog={params.get("dialog") === "1"}
          fingerprint={params.get("snapshot")}
        />
      </Suspense>
    </ThemeProvider>
  ) : (
    <StrictMode>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <App />
      </ThemeProvider>
    </StrictMode>
  ),
);

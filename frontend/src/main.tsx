import { CssBaseline, ThemeProvider } from "@mui/material";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { IsolatedPrintDocument } from "./modules/ot/print-preview/isolated-print-document.js";
import App from "./App.js";
import "./styles/application.css";
import { theme } from "./styles/theme.js";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root.");

const isolated = location.href === "otta://print/index.html";
createRoot(root).render(
  isolated ? (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <IsolatedPrintDocument />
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

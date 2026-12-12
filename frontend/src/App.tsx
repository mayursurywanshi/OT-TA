import { Typography } from "@mui/material";
import { lazy, Suspense, useRef, useState } from "react";
import { ApplicationLayout } from "./layouts/application-layout.js";
import { HomePage } from "./modules/home/home-page.js";
import {
  OtDashboardPage,
  OtDestinationPage,
} from "./modules/ot/dashboard/ot-dashboard-page.js";
import { isWebPrintOrigin } from "./modules/ot/print-preview/web-print-output.js";
import { NewRegisterPage } from "./modules/ot/register/new-register-page.js";
import { SavedRegistersPage } from "./modules/ot/saved-registers/saved-registers-page.js";
import { initialSavedRegisterQuery } from "./modules/ot/saved-registers/saved-register-query.js";
import { NavigationActions } from "./navigation/navigation-actions.js";
import { backScreen, initialScreen } from "./navigation/screens.js";
import type { Screen } from "./navigation/screens.js";
import VerificationPage from "./pages/verification/verification-page.js";
import { useBackendConnection } from "./services/use-backend-connection.js";

const DutyRegisterPage = lazy(async () => ({
  default: (await import("./modules/ot/register/duty-register-page.js"))
    .DutyRegisterPage,
}));
const PrintPreviewPage = lazy(async () => ({
  default: (await import("./modules/ot/print-preview/print-preview-page.js"))
    .PrintPreviewPage,
}));
const PrintedDocumentsPage = lazy(async () => ({
  default: (
    await import("./modules/ot/printed-documents/printed-documents-page.js")
  ).PrintedDocumentsPage,
}));
type Route = { screen: Screen; registerId?: number; justCreated?: boolean };

export default function App() {
  const [routes, setRoutes] = useState<Route[]>([{ screen: initialScreen }]);
  const route = routes[routes.length - 1]!;
  const { screen, registerId: selectedId = null, justCreated = false } = route;
  const [savedQuery, setSavedQuery] = useState(initialSavedRegisterQuery);
  const connection = useBackendConnection();
  const shouldFocus = useRef(false);
  const leaveDuty = useRef<((destination: () => void) => void) | null>(null);

  function navigate(destination: Screen, registerId?: number) {
    shouldFocus.current = true;
    if (destination === initialScreen) {
      setSavedQuery(initialSavedRegisterQuery);
      setRoutes([{ screen: initialScreen }]);
      return;
    }
    setRoutes((previous) => [
      ...previous.slice(0, -1),
      { ...route, justCreated: false },
      { screen: destination, registerId },
    ]);
  }

  function back() {
    const previous = routes[routes.length - 2]?.screen ?? backScreen(screen);
    if (previous === initialScreen || previous === "ot.dashboard")
      setSavedQuery(initialSavedRegisterQuery);
    shouldFocus.current = true;
    setRoutes((current) =>
      current.length > 1 ? current.slice(0, -1) : [{ screen: previous }],
    );
  }

  function openModuleHome() {
    if (screen === initialScreen || screen === "ot.dashboard") return;
    if (!screen.startsWith("ot.")) {
      navigate(initialScreen);
      return;
    }

    const showDashboard = () => {
      shouldFocus.current = true;
      setSavedQuery(initialSavedRegisterQuery);
      setRoutes([{ screen: initialScreen }, { screen: "ot.dashboard" }]);
    };
    if (screen === "ot.register.duty" && leaveDuty.current)
      leaveDuty.current(showDashboard);
    else showDashboard();
  }

  function openCreated(id: number) {
    shouldFocus.current = true;
    setRoutes((previous) => [
      ...previous.slice(0, -1),
      { screen: "ot.register.duty", registerId: id, justCreated: true },
    ]);
  }

  function focusScreen(node: HTMLDivElement | null) {
    if (node && shouldFocus.current) {
      shouldFocus.current = false;
      node.closest("main")?.scrollTo(0, 0);
      node.focus({ preventScroll: true });
    }
  }

  function renderScreen() {
    switch (screen) {
      case initialScreen:
        return (
          <HomePage
            connection={connection}
            openOt={() => navigate("ot.dashboard")}
            openDiagnostics={() => navigate("diagnostics")}
          />
        );
      case "ot.dashboard":
        return <OtDashboardPage connection={connection} open={navigate} />;
      case "diagnostics":
        return <VerificationPage connection={connection} />;
      case "ot.register.saved":
        return (
          <SavedRegistersPage
            query={savedQuery}
            changeQuery={setSavedQuery}
            connection={connection}
            open={(id) => navigate("ot.register.duty", id)}
            create={() => navigate("ot.register.new")}
          />
        );
      case "ot.print.documents":
        return (
          <PrintedDocumentsPage
            connection={connection}
            openPreview={() => navigate("ot.print.preview")}
          />
        );
      case "ot.print.preview":
        return (
          <PrintPreviewPage
            key={selectedId}
            initialId={selectedId}
            connection={connection}
            create={() => navigate("ot.register.new")}
            savedRegisters={() => navigate("ot.register.saved")}
          />
        );
      case "ot.register.duty":
        return (
          <DutyRegisterPage
            key={selectedId}
            id={selectedId}
            leaveFromHeader={leaveDuty}
            justCreated={justCreated && selectedId !== null}
            preview={() =>
              navigate("ot.print.preview", selectedId ?? undefined)
            }
            connection={connection}
            create={() => navigate("ot.register.new")}
            savedRegisters={() => navigate("ot.register.saved")}
          />
        );
      default:
        return <OtDestinationPage screen={screen} />;
    }
  }

  const webScreen = isWebPrintOrigin() ? screen : undefined;

  if (screen === "ot.register.new") {
    return (
      <div
        key={screen}
        data-web-screen={webScreen}
        tabIndex={-1}
        ref={focusScreen}
      >
        <NewRegisterPage
          back={back}
          onBrandClick={openModuleHome}
          home={() => navigate(initialScreen)}
          created={openCreated}
        />
      </div>
    );
  }

  return (
    <ApplicationLayout
      onBrandClick={openModuleHome}
      wide={screen === "ot.register.duty" && selectedId !== null}
      actions={
        screen !== initialScreen && (
          <NavigationActions back={back} home={() => navigate(initialScreen)} />
        )
      }
    >
      <div
        key={screen}
        data-web-screen={webScreen}
        data-print-preview={screen === "ot.print.preview" || undefined}
        tabIndex={-1}
        ref={focusScreen}
      >
        <Suspense fallback={<Typography role="status">Loading…</Typography>}>
          {renderScreen()}
        </Suspense>
      </div>
    </ApplicationLayout>
  );
}

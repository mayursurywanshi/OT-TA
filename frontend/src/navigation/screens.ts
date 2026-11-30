export const initialScreen = "home";

export type OtDestination =
  | "ot.register.new"
  | "ot.register.duty"
  | "ot.register.saved"
  | "ot.print.preview"
  | "ot.print.documents";

export type Screen =
  typeof initialScreen | "ot.dashboard" | "diagnostics" | OtDestination;

export function backScreen(screen: Screen): Screen {
  switch (screen) {
    case "home":
    case "ot.dashboard":
    case "diagnostics":
      return initialScreen;
    default:
      return "ot.dashboard";
  }
}

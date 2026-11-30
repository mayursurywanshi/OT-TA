import type { ConnectionStatus } from "../../services/use-backend-connection.js";
import { ErrorState, LoadingState, SuccessNotice } from "./feedback.js";

export type ConnectionFeedbackProps = {
  status: ConnectionStatus;
  retry: () => void;
};

export function ConnectionFeedback({ status, retry }: ConnectionFeedbackProps) {
  switch (status) {
    case "checking":
      return <LoadingState message="Checking backend connection…" />;
    case "connected":
      return <SuccessNotice message="Backend connected." />;
    case "unavailable":
      return (
        <ErrorState
          message="Backend unavailable. Check that it is running and retry."
          retry={{ label: "Retry connection", run: retry }}
        />
      );
  }
}

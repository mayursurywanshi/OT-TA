import { Box, Container, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { application } from "../../../shared/constants/application.js";

export function ApplicationBrand() {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
      <Box
        component="img"
        src="/assets/indian-railways-logo.png"
        alt="Indian Railways logo"
        width={1280}
        height={1270}
        sx={{ width: 56, height: "auto", flexShrink: 0, display: "block" }}
      />
      <Box>
        <Typography variant="h1" component="div">
          {application.name}
        </Typography>
        <Typography variant="body2">
          Overtime &amp; Travelling Allowance
        </Typography>
      </Box>
    </Stack>
  );
}

export function ApplicationHeader({ actions }: { actions?: ReactNode }) {
  return (
    <Box
      component="header"
      className="application-header"
      sx={{ bgcolor: "primary.main", color: "primary.contrastText" }}
    >
      <Container maxWidth="lg">
        <Stack
          direction="row"
          useFlexGap
          spacing={2}
          sx={{
            alignItems: "center",
            flexWrap: "wrap",
            justifyContent: "space-between",
            py: 2,
          }}
        >
          <ApplicationBrand />
          {actions && (
            <Box
              component="nav"
              aria-label="Application actions"
              sx={{
                "& .MuiButton-root.Mui-focusVisible": {
                  outlineColor: "primary.contrastText",
                },
              }}
            >
              {actions}
            </Box>
          )}
        </Stack>
      </Container>
    </Box>
  );
}

export function ApplicationMain({
  children,
  wide = false,
}: {
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <main className="application-main">
      <Container
        maxWidth={wide ? false : "lg"}
        sx={{ py: { xs: 3, sm: 5 }, ...(wide && { px: { xs: 1, sm: 2 } }) }}
      >
        {children}
      </Container>
    </main>
  );
}

export function ApplicationFooter() {
  return (
    <Box
      component="footer"
      className="application-footer"
      sx={{
        bgcolor: "background.paper",
        color: "text.secondary",
        borderTop: 1,
        borderColor: "divider",
        textAlign: "center",
        py: 1.5,
        px: 2,
      }}
    >
      <Typography variant="body2">© Mayur R. Suryawanshi 2026</Typography>
    </Box>
  );
}

export function ApplicationLayout({
  children,
  actions,
  wide,
}: {
  children: ReactNode;
  actions?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="application-layout">
      <ApplicationHeader actions={actions} />
      <ApplicationMain wide={wide}>{children}</ApplicationMain>
      <ApplicationFooter />
    </div>
  );
}

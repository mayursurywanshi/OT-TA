import { Box, Container, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { application } from "../../../shared/constants/application.js";

export function ApplicationBrand() {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
      <Box
        aria-hidden="true"
        sx={{
          bgcolor: "primary.light",
          color: "primary.dark",
          borderRadius: 1,
          px: 1,
          py: 0.5,
          fontSize: "0.875rem",
          fontWeight: 700,
        }}
      >
        OT
      </Box>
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

export function ApplicationLayout({
  children,
  actions,
  footer,
  wide = false,
}: {
  children: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <>
      <ApplicationHeader actions={actions} />
      <Container
        component="main"
        maxWidth={wide ? false : "lg"}
        sx={{ py: { xs: 3, sm: 5 }, ...(wide && { px: { xs: 1, sm: 2 } }) }}
      >
        {children}
      </Container>
      {footer && (
        <Container component="footer" maxWidth="lg" sx={{ pb: 3 }}>
          {footer}
        </Container>
      )}
    </>
  );
}

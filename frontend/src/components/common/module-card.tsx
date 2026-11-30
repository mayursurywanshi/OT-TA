import { Box, Button, Paper, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";

export function ModuleCard({
  initials,
  title,
  description,
  icon,
  action,
}: {
  initials?: string;
  title: string;
  description: string;
  icon: ReactNode;
  action?: { label: string; open: () => void };
}) {
  return (
    <Paper
      variant="outlined"
      component="article"
      sx={{
        p: { xs: 2.5, sm: 3 },
        ...(action && {
          "&:hover, &:focus-within": { borderColor: "primary.main" },
        }),
      }}
    >
      <Stack spacing={2} sx={{ height: "100%" }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
          <Box
            sx={{
              display: "grid",
              placeItems: "center",
              p: 1.25,
              bgcolor: "primary.light",
              color: "primary.dark",
              borderRadius: 1,
            }}
          >
            {icon}
          </Box>
          <Box>
            {initials && (
              <Typography component="p" variant="body2" color="primary.dark">
                {initials}
              </Typography>
            )}
            <Typography component="h2" variant="h4">
              {title}
            </Typography>
          </Box>
        </Stack>
        <Typography color="text.secondary" sx={{ flexGrow: 1 }}>
          {description}
        </Typography>
        {action ? (
          <Button
            variant="contained"
            onClick={action.open}
            sx={{ alignSelf: "flex-start" }}
          >
            {action.label}
          </Button>
        ) : (
          <Typography
            component="p"
            variant="body2"
            sx={{ py: 1.5, fontWeight: 650 }}
            color="text.secondary"
          >
            Coming Soon
          </Typography>
        )}
      </Stack>
    </Paper>
  );
}

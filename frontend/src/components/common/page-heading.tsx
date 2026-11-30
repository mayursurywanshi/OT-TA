import { Box, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";

export function PageHeading({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <Stack
      direction="row"
      useFlexGap
      spacing={2}
      sx={{
        alignItems: "start",
        flexWrap: "wrap",
        justifyContent: "space-between",
      }}
    >
      <Box>
        <Typography component="h1" variant="h2">
          {title}
        </Typography>
        {description && (
          <Typography color="text.secondary" sx={{ mt: 1 }}>
            {description}
          </Typography>
        )}
      </Box>
      {actions}
    </Stack>
  );
}

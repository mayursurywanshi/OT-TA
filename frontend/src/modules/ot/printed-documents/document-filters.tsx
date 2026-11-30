import {
  Box,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

export function DocumentFilters() {
  return (
    <Paper
      component="section"
      aria-labelledby="document-filters-title"
      aria-describedby="document-filters-note"
      variant="outlined"
      sx={{ p: 2 }}
    >
      <Stack spacing={2}>
        <Typography id="document-filters-title" component="h2" variant="h3">
          Filter Documents
        </Typography>
        <Box
          sx={{
            display: "grid",
            gap: 2,
            gridTemplateColumns: {
              xs: "1fr",
              sm: "repeat(2, minmax(0, 1fr))",
              md: "repeat(4, minmax(0, 1fr))",
            },
          }}
        >
          {[
            ["Month", "All months"],
            ["Year", "All years"],
          ].map(([label, option]) => (
            <TextField
              key={label}
              label={label}
              disabled
              select
              value=""
              slotProps={{
                inputLabel: { shrink: true },
                select: { native: true },
              }}
            >
              <option value="">{option}</option>
            </TextField>
          ))}
          {["From Date", "To Date"].map((label) => (
            <TextField
              key={label}
              label={label}
              disabled
              placeholder="DD/MM/YYYY"
              slotProps={{ inputLabel: { shrink: true } }}
            />
          ))}
        </Box>
        <Stack direction="row" spacing={1}>
          <Button variant="contained" disabled>
            Apply Filters
          </Button>
          <Button disabled>Reset</Button>
        </Stack>
        <Typography id="document-filters-note" color="text.secondary">
          Document filtering will become available when PDF generation and
          document storage are enabled.
        </Typography>
      </Stack>
    </Paper>
  );
}

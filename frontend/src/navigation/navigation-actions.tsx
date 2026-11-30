import { Button, Stack } from "@mui/material";

export function NavigationActions({
  back,
  home,
  disabled = false,
}: {
  back: () => void;
  home: () => void;
  disabled?: boolean;
}) {
  return (
    <Stack direction="row" spacing={1}>
      <Button
        variant="outlined"
        color="inherit"
        onClick={back}
        disabled={disabled}
      >
        Back
      </Button>
      <Button
        variant="outlined"
        color="inherit"
        onClick={home}
        disabled={disabled}
      >
        Home
      </Button>
    </Stack>
  );
}

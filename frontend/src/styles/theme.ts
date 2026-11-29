import { createTheme } from "@mui/material/styles";

export const theme = createTheme({
  palette: {
    primary: { main: "#173c63" },
    background: { default: "#edf2f7", paper: "#ffffff" },
  },
  typography: {
    fontFamily: "system-ui, sans-serif",
  },
  shape: { borderRadius: 12 },
});

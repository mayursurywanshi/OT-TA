import { createTheme } from "@mui/material/styles";
import { colors } from "./colors.js";

export const theme = createTheme({
  palette: {
    primary: {
      main: colors.primary,
      dark: colors.primaryDark,
      light: colors.lightBlue,
      contrastText: colors.paper,
    },
    secondary: {
      main: colors.secondary,
      dark: colors.primaryDark,
      contrastText: colors.paper,
    },
    background: { default: colors.background, paper: colors.paper },
    text: { primary: colors.text, secondary: colors.textSecondary },
    divider: colors.border,
    success: { main: colors.success, contrastText: colors.paper },
    warning: { main: colors.warning, contrastText: colors.paper },
    error: { main: colors.error, contrastText: colors.paper },
    action: {
      disabled: colors.textSecondary,
      disabledBackground: colors.border,
    },
  },
  typography: {
    fontFamily: '"Segoe UI", system-ui, Arial, sans-serif',
    h1: { fontSize: "2rem", fontWeight: 700, lineHeight: 1.2 },
    h2: { fontSize: "1.75rem", fontWeight: 700, lineHeight: 1.25 },
    h3: { fontSize: "1.25rem", fontWeight: 650, lineHeight: 1.3 },
    h4: { fontSize: "1.125rem", fontWeight: 650, lineHeight: 1.35 },
    body1: { fontSize: "1rem" },
    body2: { fontSize: "0.875rem" },
    button: { fontSize: "0.9375rem", fontWeight: 650, textTransform: "none" },
    caption: { fontSize: "0.8125rem" },
  },
  shape: { borderRadius: 8 },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ":focus-visible": {
          outline: `2px solid ${colors.primaryDark}`,
          outlineOffset: 3,
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true, disableRipple: true },
      styleOverrides: {
        root: {
          minHeight: 44,
          paddingInline: 16,
          transition: "none",
          "&:active": { boxShadow: `inset 0 0 0 2px ${colors.primaryDark}` },
          "&.Mui-focusVisible": {
            outline: `2px solid ${colors.primaryDark}`,
            outlineOffset: 3,
          },
        },
        outlined: { borderColor: "currentColor" },
      },
    },
    MuiIconButton: {
      defaultProps: { disableRipple: true },
      styleOverrides: {
        root: {
          minWidth: 44,
          minHeight: 44,
          "&.Mui-focusVisible": {
            outline: `2px solid ${colors.primaryDark}`,
            outlineOffset: 2,
          },
        },
      },
    },
    MuiTextField: { defaultProps: { variant: "outlined", size: "medium" } },
    MuiInputLabel: {
      styleOverrides: {
        root: {
          fontSize: "1rem",
          "&.MuiInputLabel-shrink": { fontSize: "1.1667rem" },
        },
        asterisk: { color: colors.error },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          minHeight: 48,
          "& .MuiOutlinedInput-notchedOutline": {
            borderColor: colors.controlBorder,
          },
          "&.Mui-readOnly": { backgroundColor: colors.background },
          "&.Mui-disabled": { backgroundColor: colors.background },
          "&.Mui-disabled input": { WebkitTextFillColor: colors.textSecondary },
          "&.Mui-error .MuiOutlinedInput-notchedOutline": {
            borderColor: colors.error,
          },
        },
      },
    },
    MuiFormHelperText: {
      styleOverrides: { root: { fontSize: "0.8125rem", marginInline: 0 } },
    },
    MuiCheckbox: {
      styleOverrides: { root: { minWidth: 44, minHeight: 44 } },
    },
    MuiPaper: { defaultProps: { elevation: 0 } },
    MuiTableCell: {
      styleOverrides: {
        root: { fontSize: "0.875rem" },
        head: { backgroundColor: colors.lightBlue, fontWeight: 650 },
      },
    },
    MuiDialog: {
      defaultProps: { fullWidth: true, maxWidth: "xs" },
      styleOverrides: { paper: { borderRadius: 12 } },
    },
  },
});

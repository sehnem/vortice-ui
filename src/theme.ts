// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Button,
  type CSSVariablesResolver,
  createTheme,
  type MantineColorsTuple,
  rem,
} from "@mantine/core";

// Teal on light surfaces, cyan on dark surfaces.
const accent: MantineColorsTuple = [
  "#e8f8fc",
  "#cdeff7",
  "#a2e3f2",
  "#6fd8ee",
  "#45c1dd",
  "#239fbc",
  "#1c86a0",
  "#176e85",
  "#135a6e",
  "#0f4558",
];

// Green for success states.
const green: MantineColorsTuple = [
  "#eef7eb",
  "#dcefd5",
  "#c0e2b4",
  "#a8d59a",
  "#91c682",
  "#7eb56f",
  "#5e9351",
  "#416c37",
  "#35592d",
  "#284522",
];

// Light neutrals for borders and secondary text.
const gray: MantineColorsTuple = [
  "#f6f9fa",
  "#eef3f6",
  "#e3ebef",
  "#d3dee4",
  "#c3d1d9",
  "#94a8b3",
  "#4d6573",
  "#3a5260",
  "#23404f",
  "#0b2f47",
];

// Dark mode is graphite with a trace of blue, so the cyan accent carries the
// color: text, muted text, borders, then surfaces from popover down to the canvas.
const dark: MantineColorsTuple = [
  "#e6edf1",
  "#b9c6ce",
  "#8b9ca8",
  "#667784",
  "#3f4d59",
  "#2b3842",
  "#1a242d",
  "#151e27",
  "#0f161d",
  "#0b1117",
];

export const theme = createTheme({
  primaryColor: "accent",
  primaryShade: { light: 7, dark: 4 },
  // The dark-mode accent is a light cyan; filled buttons on it need dark text.
  autoContrast: true,
  colors: { accent, green, gray, dark },
  black: "#0b2f47",
  white: "#ffffff",
  fontFamily: "'Work Sans Variable', 'Work Sans', system-ui, -apple-system, 'Segoe UI', sans-serif",
  fontFamilyMonospace: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace",
  headings: {
    fontFamily: "'Work Sans Variable', 'Work Sans', system-ui, sans-serif",
    fontWeight: "600",
    sizes: { h1: { fontSize: rem(28) }, h2: { fontSize: rem(22) } },
  },
  defaultRadius: "md",
  radius: { md: rem(8), lg: rem(12) },
  cursorType: "pointer",
  shadows: {
    xs: "0 1px 2px rgba(11, 47, 71, 0.04)",
    sm: "0 1px 3px rgba(11, 47, 71, 0.06), 0 1px 2px rgba(11, 47, 71, 0.03)",
    md: "0 6px 16px rgba(11, 47, 71, 0.07), 0 2px 4px rgba(11, 47, 71, 0.03)",
    lg: "0 14px 36px rgba(11, 47, 71, 0.1), 0 4px 8px rgba(11, 47, 71, 0.04)",
    xl: "0 24px 56px rgba(11, 47, 71, 0.16), 0 8px 16px rgba(11, 47, 71, 0.05)",
  },
  components: {
    Button: Button.extend({
      // Mantine resolves a named color against the light primary shade while
      // the filled background follows the active scheme. Use its scheme-aware
      // primary contrast variable for the primary action in both appearances.
      styles: (_theme, props) => ({
        root:
          !props.color &&
          !props.disabled &&
          !props.loading &&
          (!props.variant || props.variant === "filled")
            ? { color: "var(--mantine-primary-color-contrast)" }
            : {},
      }),
    }),
    Card: {
      defaultProps: { withBorder: true, padding: "lg", radius: "lg", shadow: "xs" },
      styles: { root: { background: "var(--app-surface)", borderColor: "var(--app-border)" } },
    },
    Paper: {
      defaultProps: { withBorder: true },
      styles: { root: { borderColor: "var(--app-border)" } },
    },
    Modal: { defaultProps: { radius: "lg", overlayProps: { blur: 3, backgroundOpacity: 0.4 } } },
    Popover: { defaultProps: { radius: "md", shadow: "md" } },
    Menu: { defaultProps: { radius: "md", shadow: "md" } },
    Tooltip: { defaultProps: { openDelay: 300, withArrow: true } },
    Badge: { defaultProps: { variant: "light", radius: "sm" } },
    ActionIcon: { defaultProps: { variant: "subtle", color: "gray" } },
  },
});

// Alerts and light badges use translucent status tints: Mantine's stock light variant is a
// solid pastel on light and a saturated block on dark. The text is a darker (light mode) or
// lighter (dark mode) shade of the hue, so every status reads at 4.5:1 or better.
type Tint = { bg: string; hover: string; text: string };
const LIGHT_TINTS: Record<string, Tint> = {
  red: { bg: "rgba(224, 49, 49, 0.09)", hover: "rgba(224, 49, 49, 0.14)", text: "#a61e1e" },
  orange: { bg: "rgba(217, 119, 6, 0.12)", hover: "rgba(217, 119, 6, 0.18)", text: "#8a4300" },
  yellow: { bg: "rgba(245, 159, 0, 0.14)", hover: "rgba(245, 159, 0, 0.2)", text: "#7a5200" },
  blue: { bg: "rgba(34, 139, 230, 0.1)", hover: "rgba(34, 139, 230, 0.16)", text: "#175c9c" },
  green: { bg: "rgba(65, 108, 55, 0.12)", hover: "rgba(65, 108, 55, 0.18)", text: "#2d5424" },
};
const DARK_TINTS: Record<string, Tint> = {
  red: { bg: "rgba(250, 82, 82, 0.14)", hover: "rgba(250, 82, 82, 0.2)", text: "#ff9d9d" },
  orange: { bg: "rgba(253, 126, 20, 0.14)", hover: "rgba(253, 126, 20, 0.2)", text: "#ffb36b" },
  yellow: { bg: "rgba(252, 196, 25, 0.13)", hover: "rgba(252, 196, 25, 0.19)", text: "#ffd75e" },
  blue: { bg: "rgba(77, 171, 247, 0.14)", hover: "rgba(77, 171, 247, 0.2)", text: "#93ccff" },
  green: { bg: "rgba(145, 198, 130, 0.14)", hover: "rgba(145, 198, 130, 0.2)", text: "#a8d59a" },
};
function statusTints(tints: Record<string, Tint>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, t] of Object.entries(tints)) {
    out[`--mantine-color-${name}-light`] = t.bg;
    out[`--mantine-color-${name}-light-hover`] = t.hover;
    out[`--mantine-color-${name}-light-color`] = t.text;
  }
  return out;
}

// Mantine 9's "light" variant (active nav, icon tiles, light buttons) is a solid pastel
// on light and a near-black shade on dark; a translucent tint of the accent sits better
// on both surfaces.
export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    "--mantine-color-accent-light": "rgba(23, 110, 133, 0.09)",
    "--mantine-color-accent-light-hover": "rgba(23, 110, 133, 0.14)",
    "--mantine-color-accent-light-color": "#176e85",
    "--mantine-color-gray-light": "rgba(11, 47, 71, 0.05)",
    "--mantine-color-gray-light-hover": "rgba(11, 47, 71, 0.08)",
    "--mantine-color-gray-light-color": "#4d6573",
    ...statusTints(LIGHT_TINTS),
  },
  dark: {
    "--mantine-color-accent-light": "rgba(95, 212, 234, 0.1)",
    "--mantine-color-accent-light-hover": "rgba(95, 212, 234, 0.16)",
    "--mantine-color-accent-light-color": "#6fd8ee",
    "--mantine-color-gray-light": "rgba(185, 198, 206, 0.07)",
    "--mantine-color-gray-light-hover": "rgba(185, 198, 206, 0.12)",
    "--mantine-color-gray-light-color": "#b9c6ce",
    "--mantine-color-default-border": "rgba(148, 180, 200, 0.16)",
    ...statusTints(DARK_TINTS),
  },
});

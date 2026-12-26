import type { Config } from "tailwindcss";
import colors from "tailwindcss/colors";

// Each shade can be overridden by a theme in globals.css, for example
// --zinc-50. Without an override it is the standard Tailwind color.
function themeable(name: "zinc" | "slate" | "blue") {
  return Object.fromEntries(
    Object.entries(colors[name]).map(([shade, hex]) => {
      const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return [
        shade,
        `rgb(var(--${name}-${shade}, ${rgb.join(" ")}) / <alpha-value>)`,
      ];
    }),
  );
}

const config: Config = {
  darkMode: "class",
  content: ["./app/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        zinc: themeable("zinc"),
        slate: themeable("slate"),
        blue: themeable("blue"),
        dw: {
          green: "#16a34a",
          blue: "#2563eb",
          burgundy: "#7f1d3a",
          black: "#0a0a0a",
        },
      },
      backgroundColor: {
        white: "rgb(var(--surface, 255 255 255) / <alpha-value>)",
        black: "rgb(var(--bar, 0 0 0) / <alpha-value>)",
      },
    },
  },
  plugins: [],
};
export default config;

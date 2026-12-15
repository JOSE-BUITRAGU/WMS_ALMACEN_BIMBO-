/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Segoe UI'", "system-ui", "sans-serif"],
        cond: ["'Arial Narrow'", "'Segoe UI'", "sans-serif"],
      },
      colors: {
        navy:   { DEFAULT: "#0d2249", 600: "#163166", 500: "#1d3f7a" },
        red:    { DEFAULT: "#c0192c", 500: "#e8293f", bg: "#fdeaea" },
        green:  { DEFAULT: "#0d7c3d", 500: "#34a163", bg: "#e8f5ee" },
        amber:  { DEFAULT: "#e07b00", 500: "#f59e0b", bg: "#fff4e0" },
        off:    { DEFAULT: "#f4f6fa", 200: "#eaecf2", 300: "#dfe3ec" },
        ink:    { DEFAULT: "#0d1527", 600: "#3a4560", 500: "#5a6680", 400: "#7a85a0" },
        line:   { DEFAULT: "#d0d5e2", 600: "#b8bfd0" },
      },
      boxShadow: {
        soft:   "0 1px 4px rgba(13,34,73,.08), 0 4px 16px rgba(13,34,73,.06)",
        lift:   "0 2px 8px rgba(13,34,73,.1), 0 8px 32px rgba(13,34,73,.08)",
        modal:  "0 8px 24px rgba(13,34,73,.18), 0 24px 64px rgba(13,34,73,.16)",
      },
      borderRadius: {
        DEFAULT: "5px",
        md: "6px",
        lg: "8px",
      },
      letterSpacing: {
        tightish: "-.01em",
        widish: ".06em",
        wider: ".08em",
        widest2: ".12em",
      },
    },
  },
  plugins: [],
};

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      // Keep the database, .env files and server code out of the browser.
      allow: ["index.html", "src", "lib", "public", "node_modules"],
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/data/**", "*.sqlite*"],
    },
  },
});

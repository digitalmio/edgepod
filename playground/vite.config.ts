import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { edgepod } from "@edgepod/client/vite";
import path from "path";

export default defineConfig({
  plugins: [tailwindcss(), react(), edgepod()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});

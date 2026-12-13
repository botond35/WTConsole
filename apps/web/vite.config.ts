import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true },
  build: {
    sourcemap: true,
    rolldownOptions: {
      output: {
        // Libraries change far less often than our code: keep them in their own
        // long-cached files, so a deploy only re-downloads the app chunk.
        codeSplitting: {
          groups: [
            { name: "firebase", test: /node_modules[\\/](@firebase|firebase|re2js)[\\/]/, priority: 30 },
            { name: "react", test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/, priority: 20 },
            { name: "vendor", test: /node_modules[\\/](zod|i18next|react-i18next|tslib)[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
});

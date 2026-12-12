import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// Relative addresses, so the finished folder also works from any web server or sub-folder
export default defineConfig({ base: "./", plugins: [tailwindcss()], oxc: { jsx: { runtime: "automatic" } }, build: { chunkSizeWarningLimit: 4000 }, server: { hmr: { overlay: false } } });

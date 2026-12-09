import { resolve } from "node:path";

const config = {
  output: "export",
  turbopack: { root: resolve(import.meta.dirname, "..") },
  devIndicators: false,
};

export default config;

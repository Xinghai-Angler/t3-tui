import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    main: "src/main.tsx",
  },
  format: "esm",
  platform: "node",
  target: "node22",
  outDir: "dist",
  clean: true,
  minify: true,
  shims: true,
  define: {
    "process.env.DEV": JSON.stringify("false"),
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  deps: {
    alwaysBundle: [/^(?!node:).*/],
    onlyBundle: false,
  },
  outputOptions: {
    codeSplitting: false,
  },
  plugins: [
    {
      name: "stub-optional-ink-devtools",
      resolveId(id) {
        if (id === "react-devtools-core") {
          return "\0stub:react-devtools-core";
        }
      },
      load(id) {
        if (id === "\0stub:react-devtools-core") {
          return "export default { initialize() {}, connectToDevTools() {} };";
        }
      },
    },
  ],
});

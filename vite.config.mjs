import { defineConfig, loadEnv, transformWithEsbuild } from "vite";
import react from "@vitejs/plugin-react";
import { enforcedDevContentSecurityPolicy } from "./src/restaurant/security/contentSecurityPolicy.js";

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), "");
  const env = {
    NODE_ENV: mode === "production" ? "production" : "development",
    PUBLIC_URL: "",
  };
  for (const [key, value] of Object.entries(fileEnv)) {
    if (key.startsWith("REACT_APP_") || key === "PUBLIC_URL") env[key] = value;
  }
  for (const [key, value] of Object.entries(process.env)) {
    if ((key.startsWith("REACT_APP_") || key === "PUBLIC_URL") && value != null) env[key] = value;
  }
  const publicUrl = env.PUBLIC_URL || "";
  return {
    base: publicUrl || "/",
    plugins: [
      {
        name: "nac-js-jsx",
        enforce: "pre",
        async transform(code, id) {
          if (!/\/src\/.*\.js$/.test(id)) return null;
          return transformWithEsbuild(code, id, { loader: "jsx", jsx: "transform" });
        },
      },
      {
        name: "nac-build-id",
        transformIndexHtml(html) {
          return html.replaceAll("__NAC_BUILD_ID__", env.REACT_APP_BUILD_ID || "");
        },
      },
      react(),
      {
        name: "nac-dev-csp",
        apply: "serve",
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            res.setHeader("Content-Security-Policy", enforcedDevContentSecurityPolicy());
            next();
          });
        },
      },
    ],
    envPrefix: ["REACT_APP_"],
    define: {
      "process.env": JSON.stringify(env),
    },
    build: {
      outDir: "build",
      assetsDir: "static",
      emptyOutDir: true,
    },
    publicDir: "public",
    esbuild: {
      loader: "jsx",
      include: /src\/.*\.jsx?$/,
      exclude: [],
    },
    optimizeDeps: {
      esbuildOptions: {
        loader: { ".js": "jsx" },
      },
    },
    server: {
      host: "127.0.0.1",
      port: Number(process.env.PORT) || 4196,
      strictPort: true,
    },
  };
});

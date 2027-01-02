import { mdsvex } from "mdsvex";
import adapter from "@sveltejs/adapter-vercel";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { createHighlighter, createCssVariablesTheme } from "shiki";
import devtoolsJson from "vite-plugin-devtools-json";
import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { sveltekit } from "@sveltejs/kit/vite";
import path from "path";

const themeName = "css-variables";
const cssVarsTheme = createCssVariablesTheme({ name: themeName, variablePrefix: "--shiki-" });

const highlighter = await createHighlighter({
  themes: [cssVarsTheme],
  langs: ["typescript", "javascript", "svelte", "bash", "json", "css", "html"],
});

const getOrigin = () => {
  if (process.env.VERCEL_ENV === "production") return "https://www.dexterlabs.nl";
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;

  return "https://www.dexterlabs.nl";
};

// Forms are only accepted from the origin above, so name the other addresses this build runs at.
const trustedOrigins = process.env.VERCEL
  ? [process.env.VERCEL_BRANCH_URL].filter(Boolean).map((host) => `https://${host}`)
  : ["http://localhost:5173", "http://localhost:4173"];

export default defineConfig({
  define: { __SITE_ORIGIN__: JSON.stringify(getOrigin()) },
  plugins: [
    sveltekit({
      // Consult https://svelte.dev/docs/kit/integrations
      // for more information about preprocessors
      preprocess: [
        vitePreprocess(),
        mdsvex({
          extension: ".md",
          smartypants: true,
          highlight: {
            highlighter: (code, lang) => {
              const loaded = highlighter.getLoadedLanguages();
              const useLang = lang && loaded.includes(lang) ? lang : "text";

              return highlighter.codeToHtml(code, { lang: useLang, theme: themeName }).replace(/\{/g, "&#123;").replace(/\}/g, "&#125;");
            }
          }
        })
      ],
      extensions: [".svelte", ".svx", ".md"],
      adapter: adapter(),

      prerender: {
        handleHttpError: ({ path, message }) => {
          if (path.startsWith("/_vercel/image")) return;

          throw new Error(message);
        },
        handleUnseenRoutes: "ignore"
      },
      csp: {
        mode: "auto",
        directives: {
          "default-src": ["self"],
          "script-src": ["self"],
          "style-src": ["self", "unsafe-inline"],
          "img-src": ["self", "data:", "blob:"],
          "media-src": ["self", "blob:"],
          "connect-src": ["self"],
          "font-src": ["self"],
          "object-src": ["none"],
          "base-uri": ["self"],
          "frame-ancestors": ["none"]
        }
      },
      csrf: { trustedOrigins },
      paths: { origin: getOrigin() }
    }),
    devtoolsJson()
  ],
  server: {
    // --- THE CYBERPUNK ACCESS PROTOCOL ---
    fs: {
      // Explicitly allow Vite to serve/resolve files from the 'content' directory
      allow: [
        ".", // Allow the project root and its subdirectories
        path.resolve(process.cwd(), "content"), // Allow the content folder
      ]
    }
  },
  test: {
    expect: { requireAssertions: true },
    projects: [
      {
        extends: "./vite.config.ts",
        test: {
          name: "client",
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [{ browser: "chromium", headless: true }],
          },
          include: ["src/**/*.svelte.{test,spec}.{js,ts}"],
          exclude: ["src/lib/server/**"],
        },
      },
      {
        extends: "./vite.config.ts",
        test: {
          name: "server",
          environment: "node",
          include: ["src/**/*.{test,spec}.{js,ts}"],
          exclude: ["src/**/*.svelte.{test,spec}.{js,ts}"],
        },
      },
    ],
  },
});

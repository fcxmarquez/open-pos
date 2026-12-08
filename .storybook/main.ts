import path from "node:path";
import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/nextjs-vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const config: StorybookConfig = {
  stories: ["../stories/**/*.stories.@(js|jsx|mjs|ts|tsx)"],
  addons: [
    "@storybook/addon-docs",
    "@storybook/addon-a11y",
    "@chromatic-com/storybook",
  ],
  framework: "@storybook/nextjs-vite",
  staticDirs: [
    "../public",
    { from: "../app/fonts", to: "/fonts" },
  ],
  viteFinal: async (config) => {
    config.resolve ??= {};
    // Exact-match regexes: a string alias is a prefix match in Vite, so "@/db"
    // would also rewrite "@/db/schema" to "mocks/db.ts/schema".
    const mockAliases = (
      [
        ["@/app/actions/admin-corte-history", "admin-corte-history"],
        ["@/app/actions/admin-dashboard", "admin-dashboard"],
        ["@/app/actions/session-queries", "session-queries"],
        ["@/app/actions/sessions", "sessions"],
        ["@/db", "db"],
      ] as [string, string][]
    ).map(([specifier, mockFile]) => ({
      find: new RegExp(`^${specifier.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`),
      replacement: path.resolve(__dirname, `./mocks/${mockFile}.ts`),
    }));
    // Regex keys need the array form, so convert an object alias map if present.
    const existing = config.resolve.alias;
    const existingAliases = Array.isArray(existing)
      ? existing
      : Object.entries(existing ?? {}).map(([find, replacement]) => ({
          find,
          replacement,
        }));
    config.resolve.alias = [...mockAliases, ...existingAliases];
    return config;
  },
};
export default config;

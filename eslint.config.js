import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import ts from "typescript-eslint";
import vue from "eslint-plugin-vue";

export default defineConfig([
  globalIgnores([
    "**/dist/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
  ]),
  js.configs.recommended,
  ...ts.configs.recommended,
  ...vue.configs["flat/essential"],
  {
    files: ["**/*.vue"],
    languageOptions: { parserOptions: { parser: ts.parser } },
    // vue-tsc checks identifiers in TypeScript script-setup blocks.
    rules: { "no-undef": "off", "vue/multi-word-component-names": "off" },
  },
]);

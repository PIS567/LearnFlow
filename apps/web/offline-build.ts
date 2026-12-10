import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
export function offlineShell(): Plugin {
  return {
    name: "offline-shell",
    apply: "build",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const files = Object.keys(bundle)
          .filter((file) => !file.endsWith(".map"))
          .sort();
        const template = readFileSync(
          new URL("./offline-worker.js", import.meta.url),
          "utf8",
        );
        const hash = createHash("sha256").update(template);
        for (const file of files) {
          const asset = bundle[file];
          hash
            .update(file)
            .update(asset.type === "asset" ? asset.source : asset.code);
        }
        const worker = template
          .replace("__ASSETS__", JSON.stringify(files))
          .replace(
            "__REVISION__",
            JSON.stringify(hash.digest("hex").slice(0, 16)),
          );
        this.emitFile({ type: "asset", fileName: "sw.js", source: worker });
      },
    },
  };
}

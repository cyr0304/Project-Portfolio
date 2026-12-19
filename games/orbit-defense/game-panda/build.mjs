/**
 * Builds the two artifacts the plugin ships:
 *   dist/server.mjs         — MCP server, bundled with its SDK dependencies
 *   dist/solar-panel.html   — self-contained game panel (inlined JS + CSS + sprites)
 *
 * Both are dependency-free at install time: nothing but the files in dist/ (plus
 * Node) is needed for the installed plugin to run. The panel's sprites are
 * inlined as data URIs so a single HTML file stays self-contained.
 */
import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, "dist");
const PANEL_MAX_BYTES = 4 * 1024 * 1024;

const kib = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`;
const kibTotal = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`;

/**
 * Original geometric sprites for this public edition. They are
 * exposed to the panel as the virtual module `virtual:sprites`, so the bundle
 * carries the bytes and the panel has no external requests to make.
 */
const SPRITES = [
  { export: "SUN_PORTRAIT", file: "sun-portrait.svg", mime: "image/svg+xml" },
  { export: "PANDA", file: "panda.svg", mime: "image/svg+xml" },
];

let spriteBytes = 0;

const spritesPlugin = {
  name: "inline-sprites",
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^virtual:sprites$/ }, () => ({
      path: "sprites",
      namespace: "sprites",
    }));
    pluginBuild.onLoad({ filter: /.*/, namespace: "sprites" }, async () => {
      spriteBytes = 0;
      const lines = [];
      for (const sprite of SPRITES) {
        const file = path.join(root, "assets", sprite.file);
        let bytes;
        try {
          bytes = await readFile(file);
        } catch (error) {
          throw new Error(
            `missing sprite ${sprite.file} (${error.code}); restore the SVGs in assets/`,
          );
        }
        spriteBytes += bytes.byteLength;
        lines.push(
          `export const ${sprite.export} = "data:${sprite.mime};base64,${bytes.toString("base64")}";`,
        );
      }
      return { contents: lines.join("\n"), loader: "js" };
    });
  },
};

await mkdir(dist, { recursive: true });

// --- server -----------------------------------------------------------------
const serverResult = await build({
  entryPoints: [path.join(root, "src/server.mjs")],
  outfile: path.join(dist, "server.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  sourcemap: false,
  legalComments: "none",
  banner: { js: "/* solar-system MCP server — bundled; see src/server.mjs */" },
  metafile: true,
});
const serverBytes = Object.values(serverResult.metafile.outputs)[0].bytes;

// --- panel ------------------------------------------------------------------
const panelResult = await build({
  entryPoints: [path.join(root, "src/panel.mjs")],
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "chrome110",
  minify: true,
  write: false,
  legalComments: "none",
  // The panel is a UTF-8 HTML document, so keep CJK strings literal instead of
  // letting esbuild expand them into \uXXXX escapes (smaller, and greppable).
  charset: "utf8",
  plugins: [spritesPlugin],
});
const script = panelResult.outputFiles[0].text;
const styles = await readFile(path.join(root, "src/panel.css"), "utf8") + "\n" + await readFile(path.join(root, "../shared/fleet.css"), "utf8");
const template = await readFile(path.join(root, "src/panel.html"), "utf8");

const html = template
  // Replacer functions keep `$&`-style sequences inside the payload literal.
  .replace("/*__STYLES__*/", () => styles.trimEnd())
  .replace("/*__SCRIPT__*/", () => script.trimEnd());

const htmlPath = path.join(dist, "solar-panel.html");
await writeFile(htmlPath, html, "utf8");

const htmlBytes = Buffer.byteLength(html);
if (htmlBytes > PANEL_MAX_BYTES) {
  throw new Error(
    `panel HTML is ${kib(htmlBytes)}, above the host's 4 MiB resource limit`,
  );
}

const inline = html.includes("<script>\n") && !html.includes("__SCRIPT__");
if (!inline) throw new Error("panel template placeholders were not replaced");

console.log(`dist/server.mjs       ${kib(serverBytes)}`);
console.log(
  `dist/solar-panel.html ${kib(htmlBytes)} (inline JS ${kib(Buffer.byteLength(script))}, ` +
    `sprites ${kibTotal(spriteBytes)} → ${kibTotal(Math.round((spriteBytes * 4) / 3))} base64)`,
);

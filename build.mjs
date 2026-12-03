import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const project = new URL(".", import.meta.url);
const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(project),
  entryPoints: ["main.jsx"],
  bundle: true,
  minify: true,
  jsx: "automatic",
  loader: { ".svg": "dataurl" },
  outdir: "dist",
  write: false,
});

const styles = outputFiles.find((file) => file.path.endsWith(".css")).text.replace(/<\/style/gi, "<\\/style");
const script = outputFiles.find((file) => file.path.endsWith(".js")).text.replace(/<\/script/gi, "<\\/script");
const icon = (await readFile(new URL("assets/hero.svg", project))).toString("base64");
const template = await readFile(new URL("index.template.html", project), "utf8");
const html = template
  .replace("./assets/hero.svg", () => `data:image/svg+xml;base64,${icon}`)
  .replace("<!-- styles -->", () => `<style>\n${styles}\n</style>`)
  .replace("<!-- app -->", () => `<script>\n${script}\n</script>`);

await mkdir(new URL("dist/", project), { recursive: true });
await writeFile(new URL("dist/index.html", project), html);
console.log("Built dist/index.html");

if (process.argv.includes("--pages")) {
  await writeFile(new URL("index.html", project), html);
  console.log("Updated index.html for GitHub Pages");
}

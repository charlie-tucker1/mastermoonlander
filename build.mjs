// Bundles src/ into one self-contained file, dist/trainer.html (no network, no modules at run
// time, so it opens straight from the disk).   node build.mjs
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';

const js = await build({ entryPoints: ['src/main.js'], bundle: true, format: 'iife', target: 'es2020', write: false, minify: false, charset: 'utf8', legalComments: 'none' });
// styles.css first, then each drill's own stylesheet (src/drills/<name>.css), in name order.
const drillCss = (await readdir('src/drills')).filter((f) => f.endsWith('.css')).sort();
const css = [await readFile('src/styles.css', 'utf8'), ...(await Promise.all(drillCss.map((f) => readFile(`src/drills/${f}`, 'utf8'))))].join('\n');
const code = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
// The page is built to travel alone, so it carries the licence text itself.
const licence = (await readFile('LICENSE', 'utf8')).trim();
const html = `<!doctype html>
<!--
mastermoonlander, a trainer for a ZSA Moonlander layout: https://github.com/charlie-tucker1/mastermoonlander

${licence}
-->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Moonlander trainer</title>
<style>
${css}
</style>
</head>
<body>
<div id="app"></div>
<script>
${code}
</script>
</body>
</html>
`;
await mkdir('dist', { recursive: true });
await writeFile('dist/trainer.html', html);
console.log(`dist/trainer.html  ${(html.length / 1024).toFixed(0)} KB`);

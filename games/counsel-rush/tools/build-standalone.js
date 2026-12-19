const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const indexPath = path.join(root, 'index.html');
const cssPath = path.join(root, 'styles.css');
const jsPath = path.join(root, 'dist', 'game.js');
const outPath = path.join(root, 'COUNSEL-RUSH.html');

for (const file of [indexPath, cssPath, jsPath]) {
  if (!fs.existsSync(file)) {
    throw new Error(`Missing ${path.relative(root, file)}. Run "npm run build" first.`);
  }
}

const html = fs.readFileSync(indexPath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8');
const js = fs.readFileSync(jsPath, 'utf8').replace(/<\/script/gi, '<\\/script');

let out = html.replace(
  /<link rel="stylesheet" href="\.\/styles\.css">/,
  () => `<style>\n${css}\n</style>`
);
out = out.replace(
  /<script src="\.\/dist\/game\.js"><\/script>/,
  () => `<script>\n${js}\n</script>`
);

if (out === html || !out.includes('<style>') || out.includes('./dist/game.js') || out.includes('./styles.css')) {
  throw new Error('Could not inline the game assets. Check index.html link/script tags.');
}

fs.writeFileSync(outPath, out);
console.log(`Built ${path.relative(root, outPath)} (${(out.length / 1024).toFixed(0)} KB)`);

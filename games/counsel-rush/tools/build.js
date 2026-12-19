const path = require('path');
const { buildSync } = require('esbuild');

buildSync({
  absWorkingDir: path.resolve(__dirname, '..'),
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  outfile: 'dist/game.js',
  logLevel: 'info',
});

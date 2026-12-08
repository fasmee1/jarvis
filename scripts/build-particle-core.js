'use strict';
// Bundles the bento style particle sphere (ui/particle-core.js and its helpers) into one file
// for the phone remote page, which has no module folder layout to import from.
//   node scripts/build-particle-core.js   → renderer/ui/vendor/particle-core.min.js
const path = require('path');
const esbuild = require('esbuild');

esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'renderer', 'ui', 'particle-core.js')],
  outfile: path.join(__dirname, '..', 'renderer', 'ui', 'vendor', 'particle-core.min.js'),
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'chrome110',
  legalComments: 'eof',
  logLevel: 'info',
});

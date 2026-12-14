'use strict';
// Bundles the calm style holographic HUD (three.js + GLSL) into renderer/ui/vendor/hud-design.min.js.
//   node scripts/build-hud-design.js
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

// `import src from './x.frag?raw'` → the shader text
const rawShaders = {
  name: 'raw',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: path.resolve(a.resolveDir, a.path.slice(0, -4)), namespace: 'raw' }));
    b.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({ contents: fs.readFileSync(a.path, 'utf8').replace(/\r\n/g, '\n'), loader: 'text' }));
  },
};

esbuild.build({
  entryPoints: [path.join(__dirname, 'hud-design', 'src', 'entry.ts')],
  outfile: path.join(__dirname, '..', 'renderer', 'ui', 'vendor', 'hud-design.min.js'),
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'chrome130',
  legalComments: 'eof',
  logLevel: 'info',
  plugins: [rawShaders],
}).catch(() => process.exit(1));

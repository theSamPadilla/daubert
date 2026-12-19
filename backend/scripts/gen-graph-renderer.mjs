// The API's Docker context contains only backend/. Check in first-party
// renderer code like the other shared modules. Bundle libraries at build time.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url));
const output = new URL('./generated/graph.mjs', import.meta.url);
const result = await build({
  absWorkingDir: frontend, entryPoints: ['src/lib/renderSavedGraph.ts'],
  bundle: true, packages: 'external', format: 'esm', jsx: 'automatic',
  write: false, charset: 'utf8',
  banner: { js: '// Generated from frontend/src/lib/renderSavedGraph.ts. Run npm run gen:graph in backend.' },
});
const code = result.outputFiles[0].text;
if (process.argv.includes('--check')) {
  if (readFileSync(output, 'utf8') !== code) throw new Error('Run npm run gen:graph to sync the graph exporter');
} else {
  writeFileSync(output, code);
}

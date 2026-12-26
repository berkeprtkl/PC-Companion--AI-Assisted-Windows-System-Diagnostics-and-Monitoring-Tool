import { build } from 'esbuild';

const common = { bundle: true, platform: 'node', target: 'node22', sourcemap: true, external: ['electron'], logLevel: 'info' };

// Main process: ESM-free CJS bundle so Electron loads it without "type" quirks.
await build({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main/index.cjs', format: 'cjs' });
await build({ ...common, entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload/index.cjs', format: 'cjs' });

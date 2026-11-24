import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as viteBuild } from 'vite';
import * as esbuild from 'esbuild';
import { parseAppConfig } from '@devvit/shared-types/schemas/config-file.v1.js';

const root = new URL('../', import.meta.url);
const at = (relative) => fileURLToPath(new URL(relative, root));

export function buildClient(watch = false) {
  return viteBuild({
    configFile: false,
    root: at('src/client'),
    base: './',
    publicDir: false,
    build: {
      outDir: at('dist/client'),
      emptyOutDir: true,
      watch: watch ? {} : null,
      target: 'es2022',
      rolldownOptions: {input: [at('src/client/index.html'), at('src/client/preview.html')]},
      sourcemap: false
    }
  });
}

async function rankedCatalog() {
  const catalogPath = resolve(process.env.CROSSTOWN_RANKED_CATALOG ?? at('.local/ranked/season.json'));
  const raw = await readFile(catalogPath, 'utf8').catch(() => {
    throw new Error('Prepare the ranked season with scripts/prepare-calendar.py --private before building for Reddit.');
  });
  const data = JSON.parse(raw);
  if (data.provenance?.kind !== 'private-ranked-v1' || !/^[a-f0-9]{64}$/.test(data.provenance.keyId)) {
    throw new Error('This catalog is a public development fixture. Select a privately prepared ranked season.');
  }
  return {
    name: 'ranked-calendar',
    setup(build) {
      build.onResolve({filter: /^\.\/season\.json$/}, args =>
        args.importer === at('src/content/calendar.js') ? {path:catalogPath} : undefined);
    }
  };
}

async function buildGame(watch, ranked) {
  const config = parseAppConfig(await readFile(at('devvit.json'), 'utf8'), false);
  const server = {
    entryPoints: [at('src/platform/devvit.js')],
    outfile: at(config.server.dir + '/' + config.server.entry),
    format: 'cjs',
    target: 'node22',
    platform: 'node',
    bundle: true,
    plugins: ranked ? [await rankedCatalog()] : [],
    minify: true,
    logLevel: 'info'
  };
  if (watch) {
    const ctx = await esbuild.context(server);
    await Promise.all([buildClient(true), ctx.watch()]);
  } else {
    await Promise.all([buildClient(), esbuild.build(server)]);
    for (const { entry } of Object.values(config.post.entrypoints)) {
      await readFile(at(config.post.dir + '/' + entry));
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await buildGame(process.argv.includes('--watch'), process.argv.includes('--reddit'));
}

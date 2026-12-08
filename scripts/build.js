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
      license: {fileName: 'third-party-licenses.txt'},
      rolldownOptions: {input: [at('src/client/index.html'), at('src/client/preview.html')]},
      sourcemap: false
    }
  });
}

function rankedCatalog() {
  const catalogPath = resolve(process.env.CROSSTOWN_RANKED_CATALOG ?? at('.local/ranked/season.json'));
  return {
    name: 'ranked-calendar',
    setup(build) {
      build.onResolve({filter: /^\.\/season\.json$/}, args =>
        args.importer === at('src/content/calendar.js') ? {path:catalogPath,namespace:'ranked-calendar'} : undefined);
      build.onLoad({filter:/.*/,namespace:'ranked-calendar'},async () => {
        let raw;
        try {
          raw = await readFile(catalogPath,'utf8');
        } catch (error) {
          if (error.code!=='ENOENT' || process.env.CROSSTOWN_RANKED_CATALOG!==undefined) throw error;
          // A new installation draws its own private seed from the OS on first use.
          return {contents:'{"version":1,"days":{}}',loader:'json',watchFiles:[catalogPath]};
        }
        const data=JSON.parse(raw);
        if (data.version!==1 || !data.days || typeof data.days!=='object' || Array.isArray(data.days) ||
            data.provenance?.kind!=='private-ranked-v1' || !/^[a-f0-9]{64}$/.test(data.provenance.keyId)) {
          throw new Error('Expected a private ranked map calendar.');
        }
        const {loadCalendar}=await import('../src/content/calendar.js');
        const {mechanicalKey}=await import('../src/content/mechanical-key.js');
        const calendar=loadCalendar(data);
        for (const [day,pair] of Object.entries(data.days)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
              new Date(day).toISOString().slice(0,10)!==day || !pair ||
              !Object.hasOwn(pair,'primary') || !Object.hasOwn(pair,'reserve')) {
            throw new Error('Invalid dated slots in private ranked map calendar.');
          }
          const verified=calendar.getPrepared(day);
          for (const role of ['primary','reserve']) {
            const entry=pair[role];
            if (entry===null) continue; // Explicitly exhausted legacy slots stay closed.
            if (!verified?.[role] || !['entry','regular','challenge'].includes(entry.difficulty) ||
                !Array.isArray(entry.profile) || entry.profile.length!==5 || entry.key!==mechanicalKey(entry.board)) {
              throw new Error('Invalid certified map in private ranked calendar: '+day+' '+role);
            }
          }
        }
        return {contents:raw,loader:'json',watchFiles:[catalogPath]};
      });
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
    plugins: ranked ? [rankedCatalog()] : [],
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

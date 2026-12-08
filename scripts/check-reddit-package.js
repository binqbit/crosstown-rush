// Exercise the packager used by the pinned Devvit upload/publish commands, entirely on disk.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bundler } from '@devvit/cli/util/Bundler.js';
import { queryAssets } from '@devvit/cli/util/AssetUploader.js';
import { getAppSourceZip } from '@devvit/cli/util/getAppSourceZip.js';
import { Project } from '@devvit/cli/util/project.js';
import { MAX_DEVVIT_JSON_ICON_SIZE_BYTES, MAX_ASSET_FOLDER_SIZE_BYTES } from '@devvit/shared-types/Assets.js';
import JSZip from 'jszip';

const root = fileURLToPath(new URL('../', import.meta.url));
const project = await Project.new(root, 'devvit.json', 'Static');
const bundler = new Bundler();
try {
  const bundles = await bundler.bundle(project, { name: project.name, owner: '', version: '0.0.0' });
  const code = await readFile(join(root, project.server.dir, project.server.entry), 'utf8');
  assert.ok(code.length && bundles.some(bundle => bundle.server?.code === code),
    'The packaged Devvit actor must contain this build of the Reddit server');
} finally {
  await bundler.dispose();
}

const iconPath = project.appConfig.marketingAssets.icon;
const icon = await readFile(join(root, iconPath));
assert.equal(icon.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'App icon must be a PNG');
assert.deepEqual([icon.readUInt32BE(16), icon.readUInt32BE(20)], [1024, 1024], 'App icon dimensions');
assert.ok(icon.length <= MAX_DEVVIT_JSON_ICON_SIZE_BYTES, 'App icon exceeds the Reddit upload limit');

const { version } = JSON.parse(await readFile(new URL(import.meta.resolve('@devvit/web/package.json')), 'utf8'));
const assets = await queryAssets(join(root, project.clientDir), [], 'Client', version, false);
assert.ok(assets.some(asset => asset.filePath === 'third-party-licenses.txt'),
  'The shipped fonts and client libraries need their license notices');
for (const { entry } of Object.values(project.post.entrypoints)) {
  assert.ok(assets.some(asset => asset.filePath === entry), 'Missing web view entry in package: ' + entry);
}
const publicBytes = assets.reduce((sum, asset) => sum + asset.size, 0);
assert.ok(publicBytes + 2 * icon.length <= MAX_ASSET_FOLDER_SIZE_BYTES, 'Assets exceed the Reddit upload limit');

const source = await getAppSourceZip({ project, error: message => { throw new Error(message); } });
const zip = await JSZip.loadAsync(source);
const files = Object.values(zip.files).filter(entry => !entry.dir).map(entry => entry.name);
const requiredFiles = [
  'README.md', 'devvit.json', 'package.json', 'package-lock.json', 'scripts/build.js',
  'src/platform/devvit.js', 'src/content/season.json', 'docs/privacy.md', 'docs/terms.md', iconPath
];
for (const required of requiredFiles) {
  assert.ok(files.includes(required), 'Missing from review source: ' + required);
}
const privateRoots = new Set(['.git', '.devvit', '.local', '.agent-workspace', 'private-docs', 'dist', 'node_modules']);
const privateCatalog = process.env.CROSSTOWN_RANKED_CATALOG;
const catalogInRepo = privateCatalog && relative(root, resolve(privateCatalog)).split(sep).join('/');
for (const name of files) {
  const parts = name.split('/');
  assert.ok(!privateRoots.has(parts[0]) && !/^(?:\.env(?:\..*)?|seed\.key|.+\.sqlite(?:-wal|-shm)?)$/.test(parts.at(-1))
    && name !== catalogInRepo, 'Private or generated file in review source: ' + name);
}
console.log(`Devvit package OK · ${assets.length} web assets (${publicBytes} bytes) · ${files.length} review files · 1024 × 1024 icon`);

const assert = require('node:assert/strict');
const {mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {getArchiveState, patchArchive, supportedVersion} = require('../patch-archive.cjs');
const {prepareInterface, projectHtml, readInterface} = require('../interface-patch.cjs');
const {cacheName, resolveTargets, sameTargets, stockTargets, targetExpression} = require('../targets.cjs');

test('查找最近档位并保留所有目标', () => {
  const target = resolveTargets('3.0.0');
  assert.equal(target.matchedVersion, '2.30.0');
  assert.ok(sameTargets(target.targets, {chrome: 86, ios: 13}));
  assert.equal(resolveTargets('3.6.0').targets.ios, '14');
  assert.equal(resolveTargets('3.13.0').targets.ios, '15');
  assert.equal(resolveTargets('2.29.0').targets.safari, '10');
  assert.equal(resolveTargets('3.18.2').matchedVersion, '3.13.0');
  assert.equal(resolveTargets('3.18.2').newerThanData, true);
});

test('拒绝无效的最低基础库版本', () => {
  assert.throws(() => resolveTargets('3.0'), /三个数字/);
  assert.throws(() => resolveTargets('0.9.0'), /没有适用于/);
});

test('相同目标复用旧缓存，不同目标隔离缓存', () => {
  assert.equal(cacheName(resolveTargets('3.0.0').targets), 'compile-cache-enabled');
  assert.equal(cacheName(resolveTargets('3.1.0').targets), 'compile-cache-enabled');
  assert.notEqual(cacheName(resolveTargets('3.6.0').targets), 'compile-cache-enabled');
  assert.equal(cacheName(stockTargets), 'compile-cache-disabled');
});

test('界面标记区分开启、关闭和原版归档，变更限定在界面资源', () => {
  const html = '<html><body></body></html>';
  assert.equal(readInterface(html), null);
  for (const minimumVersion of ['3.13.0', null]) {
    const edits = new Map(prepareInterface({minimumVersion}, 'Chrome 86 / iOS 15'));
    assert.deepEqual(readInterface(edits.get(projectHtml)(html)), {minimumVersion});
    assert.equal(edits.size, 3);
  }
});

function createFixture(archive) {
  const header = {files: {}};
  const parts = [];
  const root = 'js/common/miniprogram-builder';
  const paths = [
    `${root}/build-server/tasks/baseFileCompiler/enhance.js`,
    `${root}/modules/corecompiler/original/js/enhance.js`,
    `${root}/modules/corecompiler/summer/plugins/script_task/babel_script_task.js`,
  ];
  let offset = 0;
  for (const [name, data] of [
    ['package.json', JSON.stringify({version: supportedVersion})],
    ...paths.map((name) => [name, `({${targetExpression(stockTargets)}});`]),
    ['untouched.txt', 'leave-as-is'],
  ]) {
    const names = name.split('/');
    const base = names.pop();
    const parent = names.reduce((dir, child) => dir.files[child] ??= {files: {}}, header);
    const bytes = Buffer.from(data);
    parent.files[base] = {offset: String(offset), size: bytes.length};
    parts.push(bytes);
    offset += bytes.length;
  }
  const json = Buffer.from(JSON.stringify(header));
  const padded = Math.ceil(json.length / 4) * 4;
  const prefix = Buffer.alloc(16 + padded);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(8 + padded, 4);
  prefix.writeUInt32LE(4 + padded, 8);
  prefix.writeUInt32LE(json.length, 12);
  json.copy(prefix, 16);
  writeFileSync(archive, Buffer.concat([prefix, ...parts]));
}

test('只从原始归档生成目标补丁，保留三平台目标和其他文件内容', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'devtools-target-fixture-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const original = path.join(dir, 'app.asar');
  const modified = path.join(dir, 'patched.asar');
  createFixture(original);
  const before = readFileSync(original);
  const {targets} = resolveTargets('2.21.0');
  patchArchive(original, modified, targets);
  assert.ok(sameTargets(getArchiveState(original).targets, stockTargets));
  assert.ok(sameTargets(getArchiveState(modified).targets, targets));
  assert.deepEqual(readFileSync(original), before);
  assert.equal(readFileSync(modified).subarray(-11).toString(), 'leave-as-is');
  assert.throws(() => patchArchive(modified, path.join(dir, 'bad.asar'), targets), /Unexpected Babel target/);
});

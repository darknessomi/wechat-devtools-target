const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const {compareVersions, describeTargets, sameTargets, stockTargets, targetExpression, transformProfile} = require('./targets.cjs');
const {prepareInterface, projectHtml, readInterface} = require('./interface-patch.cjs');

const versionFloor = '2.02.2608040';
const versionFloorParts = versionFloor.split('.').map(BigInt);
const oldTarget = targetExpression(stockTargets);
const stockPlugins = ['computed-properties'];
// Android WeChat can reject Unicode property escapes even at modern Chrome targets.
const regexPlugins = [...stockPlugins, 'unicode-property-regex'];
// The preview service parses the bundle independently of the target devices.
// Force preset-env's post-ES2019 syntax transforms even when all devices support them.
const includes = {
  stock: babelInclude(stockPlugins),
  'unicode-regex': babelInclude(regexPlugins),
  es2019: babelInclude([
    ...regexPlugins,
    // ES2020
    'optional-chaining', 'nullish-coalescing-operator', 'export-namespace-from',
    // ES2021
    'logical-assignment-operators', 'numeric-separator',
    // ES2022
    'class-properties', 'private-methods', 'private-property-in-object', 'class-static-block',
    // ES2024
    'unicode-sets-regex',
  ]),
};

function babelInclude(plugins) {
  return 'include:' + JSON.stringify(plugins.map((name) => '@babel/plugin-transform-' + name));
}

const compilerRoot = 'js/common/miniprogram-builder/';
const compilerFiles = [
  'build-server/tasks/baseFileCompiler/enhance.js',
  'modules/corecompiler/original/js/enhance.js',
  'modules/corecompiler/summer/plugins/script_task/babel_script_task.js',
];

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function updateIntegrity(entry, bytes) {
  if (!entry.integrity) return;

  const {algorithm, blockSize} = entry.integrity;
  assert.equal(algorithm, 'SHA256');
  assert.ok(Number.isInteger(blockSize) && blockSize > 0, 'Invalid ASAR hash block size');
  entry.integrity.hash = sha256(bytes);
  entry.integrity.blocks = [];
  for (let offset = 0; offset < bytes.length; offset += blockSize) {
    entry.integrity.blocks.push(sha256(bytes.subarray(offset, offset + blockSize)));
  }
}

function adjustOffsets(directory, changes) {
  for (const entry of Object.values(directory.files)) {
    if (entry.files) {
      adjustOffsets(entry, changes);
    } else if (entry.offset !== undefined) {
      const originalOffset = Number(entry.offset);
      let offset = originalOffset;
      for (const change of changes) {
        if (change.offset >= originalOffset) break;
        offset += change.bytes.length - change.originalSize;
      }
      entry.offset = String(offset);
    }
  }
}

function encodeHeader(header) {
  // ASAR stores the header size and the padded JSON string in separate Pickles.
  const json = Buffer.from(JSON.stringify(header));
  const paddedSize = Math.ceil(json.length / 4) * 4;
  const headerPickle = Buffer.alloc(8 + paddedSize);
  headerPickle.writeUInt32LE(4 + paddedSize);
  headerPickle.writeUInt32LE(json.length, 4);
  json.copy(headerPickle, 8);

  const sizePickle = Buffer.alloc(8);
  sizePickle.writeUInt32LE(4);
  sizePickle.writeUInt32LE(headerPickle.length, 4);
  return Buffer.concat([sizePickle, headerPickle]);
}

function readArchive(source) {
  const archive = fs.readFileSync(source);
  const dataOffset = 8 + archive.readUInt32LE(4);
  const jsonEnd = 16 + archive.readUInt32LE(12);
  assert.ok(jsonEnd <= dataOffset && dataOffset <= archive.length, 'Invalid ASAR header');
  const header = JSON.parse(archive.toString('utf8', 16, jsonEnd));
  const data = archive.subarray(dataOffset);
  const getEntry = (file) => file.split('/').reduce((dir, name) => dir?.files?.[name], header);
  const getFile = (entry) => {
    const offset = Number(entry?.offset);
    assert.ok(Number.isSafeInteger(offset) && offset >= 0 && offset + entry.size <= data.length);
    return data.subarray(offset, offset + entry.size);
  };

  const {version} = JSON.parse(getFile(getEntry('package.json')));
  const supported = typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version)
    && compareVersions(version.split('.').map(BigInt), versionFloorParts) > 0;
  assert.ok(supported, `微信开发者工具版本必须大于 ${versionFloor}，当前版本为 ${version}。`);
  return {data, header, getEntry, getFile, version};
}

function getArchiveState(source) {
  const {getEntry, getFile, version} = readArchive(source);
  const compilers = compilerFiles.map((file) => {
    const code = getFile(getEntry(compilerRoot + file)).toString('utf8');
    const matches = [...code.matchAll(/targets:(\{[a-z][a-z0-9]*:[^{}]+\})/g)];
    assert.equal(matches.length, 1, `Unexpected Babel target in ${file}`);
    const [expression, object] = matches[0];
    const parsed = JSON.parse(object.replace(/([a-z][a-z0-9]*):/g, '"$1":'));
    assert.equal(targetExpression(parsed), expression, `Unexpected Babel target in ${file}`);
    const profiles = Object.keys(includes).filter((key) => code.includes(includes[key]));
    assert.equal(profiles.length, 1, `Unexpected Babel include in ${file}`);
    return {targets: parsed, profile: profiles[0]};
  });
  const [first] = compilers;
  assert.ok(compilers.every((value) => sameTargets(value.targets, first.targets)), 'Inconsistent Babel targets across compiler modules');
  assert.ok(compilers.every((value) => value.profile === first.profile),
    'Inconsistent Babel transforms across compiler modules');
  const html = getEntry(projectHtml);
  return {version, ...first, ui: html ? readInterface(getFile(html).toString('utf8')) : null};
}

function patchArchive(source, destination, targets, ui = null, profile = transformProfile(targets)) {
  const {data, header, getEntry, getFile} = readArchive(source);
  const newTarget = targetExpression(targets);
  assert.ok(Object.hasOwn(includes, profile), 'Unknown Babel transform profile');
  const edits = compilerFiles.map((relativePath) => [compilerRoot + relativePath, (contents) => {
    assert.equal(contents.split(oldTarget).length, 2, `Unexpected Babel target in ${relativePath}`);
    assert.equal(contents.split(includes.stock).length, 2, `Unexpected Babel include in ${relativePath}`);
    return contents.replace(includes.stock, includes[profile]).replace(oldTarget, newTarget);
  }]);
  if (ui) edits.push(...prepareInterface(ui, describeTargets(targets)));

  const changes = edits.map(([file, edit]) => {
    const entry = getEntry(file);
    const contents = getFile(entry).toString('utf8');
    const bytes = Buffer.from(edit(contents));
    return {entry, offset: Number(entry.offset), originalSize: entry.size, bytes};
  }).sort((a, b) => a.offset - b.offset);

  adjustOffsets(header, changes);
  for (const {entry, bytes} of changes) {
    entry.size = bytes.length;
    updateIntegrity(entry, bytes);
  }

  const fd = fs.openSync(destination, 'wx');
  try {
    fs.writeFileSync(fd, encodeHeader(header));
    let offset = 0;
    for (const change of changes) {
      fs.writeFileSync(fd, data.subarray(offset, change.offset));
      fs.writeFileSync(fd, change.bytes);
      offset = change.offset + change.originalSize;
    }
    fs.writeFileSync(fd, data.subarray(offset));
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = {getArchiveState, patchArchive};

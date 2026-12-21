const assert = require('node:assert/strict');
const compatibility = require('./browserslist.json');

const stockTargets = Object.freeze({chrome: '53', ios: '8'});
const legacyTargets = Object.freeze({chrome: '86', ios: '13'});

function versionParts(version) {
  assert.match(version ?? '', /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/,
    '请输入三个数字组成的最低基础库版本，例如 3.0.0。');
  return version.split('.').map(BigInt);
}

function compareVersions(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

const releases = Object.keys(compatibility).map((version) => ({version, parts: versionParts(version)}))
  .sort((a, b) => compareVersions(a.parts, b.parts));

function resolveTargets(version) {
  const requested = versionParts(version);
  const matched = releases.findLast((release) => compareVersions(release.parts, requested) <= 0);
  assert.ok(matched, `兼容表中没有适用于基础库 ${version} 的目标。`);
  return {
    version,
    matchedVersion: matched.version,
    latestMappedVersion: releases.at(-1).version,
    newerThanData: compareVersions(requested, releases.at(-1).parts) > 0,
    targets: Object.fromEntries(compatibility[matched.version].map((entry) => entry.split(' '))),
  };
}

function targetExpression(targets) {
  const pairs = Object.entries(targets).sort(([a], [b]) => a.localeCompare(b, 'en'));
  assert.ok(pairs.length > 0, 'Babel targets 不能为空。');
  return `targets:{${pairs.map(([name, value]) => {
    assert.match(name, /^[a-z][a-z0-9]*$/);
    const version = String(value);
    assert.match(version, /^(?:0|[1-9]\d*)(?:\.\d+)*$/);
    return `${name}:${version.includes('.') ? JSON.stringify(version) : version}`;
  }).join(',')}}`;
}

function sameTargets(a, b) {
  return targetExpression(a) === targetExpression(b);
}

function transformProfile(targets) {
  return sameTargets(targets, stockTargets) ? 'stock' : 'es2019';
}

function cacheName(targets, profile = transformProfile(targets)) {
  if (sameTargets(targets, stockTargets)) return 'compile-cache-disabled';
  // Preserve both legacy slots (no suffix and -unicode-regex) when upgrading.
  const slot = sameTargets(targets, legacyTargets) ? 'enabled' : targetExpression(targets).slice(9, -1).replaceAll(/[:",]/g, '-');
  return `compile-cache-${slot}${profile === 'stock' ? '' : '-' + profile}`;
}

function describeTargets(targets) {
  const labels = {chrome: 'Chrome', ios: 'iOS', safari: 'Safari'};
  return Object.keys(targets).sort().map((name) => `${labels[name] ?? name} ${targets[name]}`).join(' / ');
}

const targetPresets = releases.map(({version}) => version);

module.exports = {
  cacheName, compareVersions, describeTargets, resolveTargets, sameTargets, stockTargets,
  targetExpression, targetPresets, transformProfile,
};

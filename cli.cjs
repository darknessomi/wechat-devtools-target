#!/usr/bin/env node
const assert = require('node:assert/strict');
const {execFileSync, spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {isDeepStrictEqual, parseArgs} = require('node:util');
const {getArchiveState, patchArchive} = require('./patch-archive.cjs');
const {cacheName, describeTargets, resolveTargets, sameTargets, stockTargets} = require('./targets.cjs');

const featureName = '按 target 优化编译（自定义）';
const defaultApp = '/Applications/wechatwebdevtools.app';
const defaultUserData = path.join(os.homedir(), 'Library', 'Application Support', '微信开发者工具');
const usage = `用法：wechat-devtools-target <target|status|enable|disable|restore|compile>
  target <最低基础库版本>        查看版本对应的编译目标
  enable <最低基础库版本>        开启或切换内置 Babel 的编译目标
  status                        查看当前工具的实际编译目标
  disable                       恢复原编译目标，界面显示关闭
  restore                       恢复原始 ASAR，移除界面标识
  compile [项目目录]             触发已打开项目的内置编译

target 和 enable 也支持 --min-lib-version <版本>。
--app <应用路径> 和 --user-data-dir <用户数据目录> 可指定安装与缓存位置。`;

function checksum(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function copyWithMetadata(source, destination) {
  execFileSync('/usr/bin/ditto', [source, destination], {stdio: 'inherit'});
}

function isAppRunning(app) {
  const processes = execFileSync('/bin/ps', ['-axo', 'comm='], {encoding: 'utf8'});
  const executable = path.join(app, 'Contents', 'MacOS', 'Electron');
  const helperPrefix = path.join(app, 'Contents', 'Frameworks', 'wechatwebdevtools Helper');
  return processes.split('\n').some((line) => {
    const command = line.trim();
    return command === executable || command.startsWith(helperPrefix);
  });
}

function assertAppClosed(app) {
  assert.ok(!isAppRunning(app), '请先退出此微信开发者工具实例，再切换编译目标。');
}

function saveOriginal(archive, backup, directory) {
  if (fs.existsSync(backup)) return;

  const pending = path.join(directory, 'original.asar');
  copyWithMetadata(archive, pending);
  fs.linkSync(pending, backup);
}

function parkCompileCache(cache, stateDirectory, previous) {
  if (!fs.existsSync(cache)) return;

  assert.ok(fs.lstatSync(cache).isDirectory(), `编译缓存路径异常：${cache}`);
  const defaultSlot = path.join(stateDirectory, cacheName(previous.targets, previous.unicodePropertyRegex));
  // A previous interrupted switch can leave both an active and a saved cache.
  const slot = fs.existsSync(defaultSlot)
    ? path.join(fs.mkdtempSync(`${defaultSlot}-`), 'cache')
    : defaultSlot;
  fs.renameSync(cache, slot);
  return slot;
}

function isOriginal(state) {
  return state.ui === null && !state.unicodePropertyRegex && sameTargets(state.targets, stockTargets);
}

function sameCompiler(a, b) {
  return sameTargets(a.targets, b.targets) && a.unicodePropertyRegex === b.unicodePropertyRegex;
}

function sameState(a, b) {
  return sameCompiler(a, b) && isDeepStrictEqual(a.ui, b.ui);
}

function prepareLauncher(stateDirectory, userDataDirectory) {
  const names = ['cli.cjs', 'restart.cjs', 'patch-archive.cjs', 'interface-patch.cjs', 'targets.cjs', 'browserslist.json'];
  const files = names.map((name) => [name, fs.readFileSync(path.join(__dirname, name))]);
  const hash = createHash('sha256');
  for (const [name, bytes] of files) hash.update(name).update('\0').update(bytes).update('\0');
  const directory = path.join(stateDirectory, 'launchers', hash.digest('hex'));
  const launcher = {node: process.execPath, script: path.join(directory, 'restart.cjs'), userDataDirectory};

  function install() {
    if (fs.existsSync(directory)) return;
    const parent = path.dirname(directory);
    fs.mkdirSync(parent, {recursive: true, mode: 0o700});
    const staging = fs.mkdtempSync(path.join(parent, '.install-'));
    try {
      for (const [name, bytes] of files) fs.writeFileSync(path.join(staging, name), bytes, {mode: 0o600});
      try {
        fs.renameSync(staging, directory);
      } catch (error) {
        if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST') throw error;
      }
    } finally {
      fs.rmSync(staging, {recursive: true, force: true});
    }
  }
  return {launcher, install};
}

function switchTarget({app, archive, backup, cache, stateDirectory}, previous, next, installLauncher) {
  assertAppClosed(app);
  fs.mkdirSync(stateDirectory, {recursive: true, mode: 0o700});
  const lock = path.join(stateDirectory, 'switching');
  fs.mkdirSync(lock);
  try {
    const activeChecksum = checksum(archive);
    const previousWasOriginal = isOriginal(previous);
    if (previousWasOriginal) saveOriginal(archive, backup, lock);
    assert.ok(fs.existsSync(backup), '找不到原始 ASAR，已停止切换。');
    assert.ok(fs.lstatSync(backup).isFile(), `备份路径异常：${backup}`);

    const expected = previousWasOriginal ? backup : path.join(lock, 'expected.asar');
    // Reproduce the installed patch exactly, including builds predating the regex fix.
    if (!previousWasOriginal) patchArchive(backup, expected, previous.targets, previous.ui, previous.unicodePropertyRegex);
    assert.equal(activeChecksum, checksum(expected), '当前 ASAR 与备份对应的工具不一致，已停止切换。');

    const stagedDirectory = fs.mkdtempSync(path.join(path.dirname(archive), '.target-optimization-'));
    try {
      const stagedArchive = path.join(stagedDirectory, 'app.asar');
      copyWithMetadata(backup, stagedArchive);
      if (!isOriginal(next)) {
        const patched = path.join(lock, 'patched.asar');
        patchArchive(backup, patched, next.targets, next.ui, next.unicodePropertyRegex);
        fs.writeFileSync(stagedArchive, fs.readFileSync(patched));
      }
      assert.ok(sameState(getArchiveState(stagedArchive), next));
      installLauncher?.();

      assertAppClosed(app);
      assert.equal(checksum(archive), activeChecksum, '切换期间 ASAR 已变化，已停止切换。');
      const compilerChanged = !sameCompiler(previous, next);
      const parked = compilerChanged ? parkCompileCache(cache, stateDirectory, previous) : undefined;
      const nextCache = path.join(stateDirectory, cacheName(next.targets, next.unicodePropertyRegex));
      let restored = false;
      try {
        if (compilerChanged && fs.existsSync(nextCache)) {
          fs.mkdirSync(path.dirname(cache), {recursive: true});
          fs.renameSync(nextCache, cache);
          restored = true;
        }
        fs.renameSync(stagedArchive, archive);
      } catch (error) {
        if (restored) fs.renameSync(cache, nextCache);
        if (parked) fs.renameSync(parked, cache);
        throw error;
      }
    } finally {
      fs.rmSync(stagedDirectory, {recursive: true, force: true});
    }
  } finally {
    fs.rmSync(lock, {recursive: true, force: true});
  }
}

function printMapping(mapping) {
  console.log(`最低基础库 ${mapping.version} → 兼容表 ${mapping.matchedVersion} → ${describeTargets(mapping.targets)}`);
  if (mapping.newerThanData) {
    console.log(`使用当前兼容表最后一档 ${mapping.latestMappedVersion}。`);
  }
}

function printState({targets, ui, unicodePropertyRegex}) {
  const preset = ui?.preset ?? ui?.minimumVersion;
  const active = ui ? typeof preset === 'string' : !sameTargets(targets, stockTargets);
  const mode = active ? '已启用' : '已关闭';
  const details = active && ui ? `兼容档位 ${resolveTargets(preset).matchedVersion}，` : '';
  console.log(`${featureName}：${mode}（${details}${describeTargets(targets)}）`);
  if (active && !sameTargets(targets, stockTargets)) {
    console.log(unicodePropertyRegex ? 'Unicode 属性正则：已强制转换' : '旧版补丁未强制转换 Unicode 属性正则，请重新 enable。');
  }
  if (ui === null && active) console.log('当前使用旧版补丁，重新 enable 后可显示界面状态。');
}

function main(defaultMinimumVersion) {
  const {positionals, values} = parseArgs({
    allowPositionals: true,
    options: {
      app: {type: 'string', default: defaultApp},
      'user-data-dir': {type: 'string', default: defaultUserData},
      'min-lib-version': {type: 'string'},
      help: {type: 'boolean', short: 'h'},
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const [action, argument, ...extra] = positionals;
  assert.ok(['target', 'status', 'enable', 'disable', 'restore', 'compile'].includes(action) && extra.length === 0, usage);
  const takesVersion = action === 'target' || action === 'enable';
  assert.ok(takesVersion || values['min-lib-version'] === undefined, usage);
  assert.ok(takesVersion || action === 'compile' || argument === undefined, usage);
  assert.ok(argument === undefined || values['min-lib-version'] === undefined, '请只指定一次最低基础库版本。');
  const mapping = takesVersion
    ? resolveTargets(values['min-lib-version'] ?? argument ?? (action === 'enable' ? defaultMinimumVersion : undefined))
    : undefined;
  if (mapping) printMapping(mapping);
  if (action === 'target') return;

  const app = fs.realpathSync(values.app);
  const archive = path.join(app, 'Contents', 'Resources', 'app.asar');
  assert.ok(fs.lstatSync(archive).isFile(), `ASAR 路径异常：${archive}`);
  const current = getArchiveState(archive);
  const profileHash = createHash('md5').update(archive).digest('hex');
  const userDataDirectory = path.resolve(values['user-data-dir']);
  const profile = path.join(userDataDirectory, profileHash);
  const cache = path.join(profile, 'WeappCache', 'WeappCompileCache');
  const stateDirectory = path.join(profile, 'TargetOptimization', current.version);
  const backup = path.join(stateDirectory, 'app.original.asar');

  if (action === 'compile') {
    assert.ok(app === defaultApp && values['user-data-dir'] === defaultUserData, 'compile 仅连接默认安装及配置目录。');
    printState(current);
    const cli = path.join(app, 'Contents', 'MacOS', 'wechatide');
    const args = ['-c', 'TargetOptimization', 'simulator_refresh', '--project', fs.realpathSync(argument || '.')];
    const result = spawnSync(cli, args, {stdio: 'inherit'});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    return;
  }

  let next = current;
  let installLauncher;
  if (action === 'enable' || action === 'disable') {
    const {launcher, install} = prepareLauncher(stateDirectory, userDataDirectory);
    next = {
      targets: mapping?.targets ?? stockTargets,
      unicodePropertyRegex: !!mapping && !sameTargets(mapping.targets, stockTargets),
      ui: {preset: mapping?.matchedVersion ?? null, launcher},
    };
    installLauncher = install;
  }
  if (action === 'restore') next = {targets: stockTargets, unicodePropertyRegex: false, ui: null};
  if (!sameState(current, next)) {
    switchTarget({app, archive, backup, cache, stateDirectory}, current, next, installLauncher);
  } else {
    installLauncher?.();
  }
  printState(next);
  if (fs.existsSync(backup)) console.log(`原始 ASAR：${backup}`);
}

function run(defaultMinimumVersion) {
  try {
    main(defaultMinimumVersion);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = {isAppRunning, run};

if (require.main === module) run();

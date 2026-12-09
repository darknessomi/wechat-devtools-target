const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const {setTimeout} = require('node:timers/promises');
const {isAppRunning} = require('./cli.cjs');
const {targetPresets} = require('./targets.cjs');

function processExists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
}

async function restart([pid, app, userDataDirectory, preset]) {
  const parent = Number(pid);
  assert.ok(Number.isSafeInteger(parent) && parent > 1);
  assert.ok(preset === 'off' || targetPresets.includes(preset), 'Target 预设无效。');
  const deadline = Date.now() + 60_000;
  while (processExists(parent) || isAppRunning(app)) {
    if (Date.now() >= deadline) throw new Error('微信开发者工具仍在运行，Target 未切换。');
    await setTimeout(200);
  }

  const options = ['--app', app, '--user-data-dir', userDataDirectory];
  const action = preset === 'off' ? ['disable'] : ['enable', preset];
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'cli.cjs'), ...action, ...options], {encoding: 'utf8'});
  } catch (error) {
    throw new Error(error.stderr?.trim() || error.message);
  } finally {
    execFileSync('/usr/bin/open', ['-a', app]);
  }
}

restart(process.argv.slice(2)).catch((error) => {
  execFileSync('/usr/bin/osascript', [
    '-e', 'on run argv',
    '-e', 'display alert "Target 切换失败" message (item 1 of argv)',
    '-e', 'end run',
    error.message,
  ]);
  process.exitCode = 1;
});

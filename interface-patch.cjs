const assert = require('node:assert/strict');
const path = require('node:path');
const {describeTargets, resolveTargets, stockTargets, targetPresets} = require('./targets.cjs');

const projectHtml = 'html/electron-project.html';
const projectToolbars = [
  ['js/3de0f85fd5f78f056ead1ddcdeae409d.js', 'd', 'shouldShowTitle:!this.props.isMiniAppPluginMode&&!u.default.liteProject'],
  ['js/fc4681d964783a4656cfb65db703eefe.js', 'u', 'onClick:this.actionClick'],
];
const legacyMarker = '<!-- wechat-devtools-target/ui-v1 ';
const marker = '<!-- wechat-devtools-target/ui-v2 ';
const channel = 'wechat-devtools-target:open-menu';
const projectPages = [projectHtml, 'html/electron-project-lite.html'];

function replaceOnce(source, before, after) {
  assert.equal(source.split(before).length, 2, `未找到预期的工具入口：${before}`);
  return source.replace(before, () => after);
}

function toolbarBadge(React, state) {
  const enabled = state.minimumVersion !== null;
  const label = enabled ? `Target 开启 · 最低 ${state.minimumVersion}` : 'Target 关闭';
  const title = `${label} · Babel ${state.targetLabel}`;
  return React.createElement('span', {
    role: 'status',
    title,
    'aria-label': title,
    style: {
      display: 'inline-flex', alignItems: 'center', alignSelf: 'center', marginInline: '6px',
      padding: '2px 6px', border: '1px solid', borderRadius: '4px', whiteSpace: 'nowrap',
      fontSize: '11px', lineHeight: '16px', flexShrink: 0,
      background: 'var(--BG-3, #333)', color: enabled ? '#efad47' : 'var(--FG-0, #eee)',
    },
  }, label);
}

function toolbarButton(React, state) {
  const label = state.preset === null ? 'Target 关闭' : `Target ${state.preset}`;
  const title = `${label} · Babel ${state.targetLabel} · 切换后重启`;
  return React.createElement('button', {
    type: 'button',
    title,
    'aria-label': title,
    'aria-haspopup': 'menu',
    onClick: (event) => {
      event.stopPropagation();
      window.openWechatDevtoolsTargetMenu();
    },
    style: {
      display: 'inline-flex', alignItems: 'center', alignSelf: 'center', marginInline: '6px',
      padding: '2px 6px', border: '1px solid', borderRadius: '4px', whiteSpace: 'nowrap',
      fontSize: '11px', lineHeight: '16px', flexShrink: 0, cursor: 'pointer',
      background: 'var(--BG-3, #333)', color: state.preset === null ? 'var(--FG-0, #eee)' : '#efad47',
    },
  }, label);
}

function installTargetMenu(channel, projectPages, state, presets) {
  const {app, BrowserWindow, dialog, ipcMain, Menu} = require('electron/main');
  const {spawn} = require('node:child_process');
  const {accessSync, constants} = require('node:fs');
  const path = require('node:path');
  const {pathToFileURL} = require('node:url');
  let switching = false;

  function restart(preset) {
    if (switching || preset === state.preset) return;
    switching = true;
    const {node, script, userDataDirectory} = state.launcher;
    const appPath = path.resolve(process.resourcesPath, '../..');
    const showError = (error) => {
      switching = false;
      dialog.showErrorBox('Target 切换失败', error.message);
    };
    try {
      const getService = require('../../js/9eee66f818065fa6881814a83bcfe0cf.js').default;
      const {IAppService} = require('../../js/b7722ded9619c39fa9e695c5470334fc.js');
      const appService = getService(IAppService);
      accessSync(node, constants.X_OK);
      accessSync(script, constants.R_OK);
      const worker = spawn(node, [script, String(process.pid), appPath, userDataDirectory, preset ?? 'off'], {
        detached: true,
        stdio: 'ignore',
      });
      worker.once('error', showError);
      worker.once('exit', () => { switching = false; });
      worker.once('spawn', () => {
        worker.unref();
        appService.quit();
      });
    } catch (error) {
      showError(error);
    }
  }

  ipcMain.on(channel, (event) => {
    const frame = event.senderFrame;
    if (switching || !frame || frame !== event.sender.mainFrame) return;
    if (!frame.url.startsWith('file:///')) return;
    const {pathname} = new URL(frame.url);
    const appPath = app.getAppPath();
    if (!projectPages.some((page) => pathname === pathToFileURL(path.join(appPath, page)).pathname)) return;
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return;
    Menu.buildFromTemplate(presets.map(({version, label}) => ({
      label,
      type: 'radio',
      checked: state.preset === version,
      click: () => restart(version),
    }))).popup({window});
  });
}

function prepareInterface(ui, targetLabel) {
  const interactive = Object.hasOwn(ui, 'preset');
  const toolbar = interactive ? toolbarButton : toolbarBadge;
  const toolbarState = interactive ? {preset: ui.preset, targetLabel} : {...ui, targetLabel};
  const toolbarCall = `(${toolbar})(e,${JSON.stringify(toolbarState)})`;
  const stateMarker = interactive ? marker : legacyMarker;
  const changes = [[projectHtml, (source) => replaceOnce(source, '</body>', `${stateMarker}${JSON.stringify(ui)} --></body>`)]];
  for (const [file, component, lastProp] of projectToolbars) {
    changes.push([file, (source) => {
      const button = `e.createElement(${component}.default,{id:"toolbar-upload",`;
      const decorated = replaceOnce(source, button, `e.createElement(e.Fragment,null,${toolbarCall},${button}`);
      return replaceOnce(decorated, lastProp + '})}}exports.default', lastProp + '}))}}exports.default');
    }]);
  }
  if (interactive) {
    const presets = targetPresets.map((version) => ({
      version,
      label: `${version} · ${describeTargets(resolveTargets(version).targets)}`,
    }));
    presets.push({version: null, label: `关闭 · ${describeTargets(stockTargets)}`});
    const preloadAnchor = "const ipcRenderer = require('electron').ipcRenderer;";
    changes.push(['js/electron/preload.js', (source) => replaceOnce(source, preloadAnchor, `${preloadAnchor}
  Object.defineProperty(window, 'openWechatDevtoolsTargetMenu', {
    value: () => ipcRenderer.send(${JSON.stringify(channel)}),
  });`)]);
    const mainArgs = [channel, projectPages, ui, presets].map((value) => JSON.stringify(value)).join(',');
    changes.push(['js/electron/main.js', (source) => `${source}\n;(${installTargetMenu})(${mainArgs});\n`]);
  }
  return changes;
}

function readInterface(html) {
  const stateMarker = html.includes(marker) ? marker : legacyMarker;
  const begin = html.indexOf(stateMarker);
  if (begin < 0) return null;
  const end = html.indexOf(' -->', begin + stateMarker.length);
  assert.ok(end > begin, '工具归档中的界面补丁标记不完整。');
  const state = JSON.parse(html.slice(begin + stateMarker.length, end));
  if (stateMarker === marker) {
    const {preset, launcher: {node, script, userDataDirectory}} = state;
    assert.ok(preset === null || targetPresets.includes(preset), '工具归档中的 Target 预设无效。');
    assert.ok([node, script, userDataDirectory].every((value) => typeof value === 'string' && path.isAbsolute(value)));
    return state;
  }
  assert.ok(state.minimumVersion === null || /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(state.minimumVersion));
  return {minimumVersion: state.minimumVersion};
}

module.exports = {prepareInterface, projectHtml, readInterface};

const assert = require('node:assert/strict');

const projectHtml = 'html/electron-project.html';
const projectToolbars = [
  ['js/3de0f85fd5f78f056ead1ddcdeae409d.js', 'd', 'shouldShowTitle:!this.props.isMiniAppPluginMode&&!u.default.liteProject'],
  ['js/fc4681d964783a4656cfb65db703eefe.js', 'u', 'onClick:this.actionClick'],
];
const marker = '<!-- wechat-devtools-target/ui-v1 ';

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

function prepareInterface(ui, targetLabel) {
  const badgeCall = `(${toolbarBadge})(e,${JSON.stringify({...ui, targetLabel})})`;
  const changes = [[projectHtml, (source) => replaceOnce(source, '</body>', `${marker}${JSON.stringify(ui)} --></body>`)]];
  for (const [file, component, lastProp] of projectToolbars) {
    changes.push([file, (source) => {
      const button = `e.createElement(${component}.default,{id:"toolbar-upload",`;
      const decorated = replaceOnce(source, button, `e.createElement(e.Fragment,null,${badgeCall},${button}`);
      return replaceOnce(decorated, lastProp + '})}}exports.default', lastProp + '}))}}exports.default');
    }]);
  }
  return changes;
}

function readInterface(html) {
  const begin = html.indexOf(marker);
  if (begin < 0) return null;
  const end = html.indexOf(' -->', begin);
  assert.ok(end > begin, '工具归档中的界面补丁标记不完整。');
  const state = JSON.parse(html.slice(begin + marker.length, end));
  assert.ok(state.minimumVersion === null || /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(state.minimumVersion));
  return {minimumVersion: state.minimumVersion};
}

module.exports = {prepareInterface, projectHtml, readInterface};

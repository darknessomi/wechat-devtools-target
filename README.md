# wechat-devtools-target · 微信小程序主包瘦身工具

如果小程序主包里占空间的是编译后的 JavaScript，`wechat-devtools-target` 可以按线上最低基础库版本调整微信开发者工具内置 Babel 的编译目标，减少为旧引擎生成的代码。编译、预览和上传继续使用微信开发者工具，补丁可以关闭，也可以恢复原始文件。

支持 macOS 微信开发者工具 Nightly `2.02.2612042` 和 `2.02.2612082`。同一小程序的两次历史上传中，主包从 1,949.0 KB 降至 1,670.1 KB，减少 14.3%。[查看打包记录](#一次实际打包结果)

Reduce WeChat Mini Program bundle size by adjusting the built-in Babel targets in WeChat DevTools to match the minimum supported base library version.

## 微信小程序主包太大，怎么瘦身？

上传提示主包超过 2 MB 时，先在微信开发者工具中打开「代码静态依赖分析」，查看体积最大的文件。对较大的代码文件，点开依赖图，看是哪个页面或组件把它带进了主包。不同的体积来源有不同的处理办法。[微信开发者工具操作说明](https://developers.weixin.qq.com/miniprogram/dev/devtools/codeanalyse.html)

| 主包里什么占空间 | 先做什么 |
| --- | --- |
| 图片、音频或字体 | 从最大的资源入手压缩。必须随包使用的图标保留在本地，允许联网加载的大图和音频可移到 CDN。 |
| 某个功能独用的页面、组件或依赖 | 把功能和它独用的文件放进同一分包。例如只有订单详情用到的组件，应在详情页的 JSON 里注册，并移除 `app.json` 中对应的全局引用。 |
| 首页确实需要的 JavaScript | 对照源码和编译产物。如果体积主要来自某个第三方库，先精简引入的模块。如果增强编译把原本简短的现代语法展开成了大量兼容代码，再核对线上最低基础库，试用本补丁。 |

微信官方列出了分包、资源外置和无用文件清理的具体做法。如果决定试用编译补丁，可以先查出自己项目对应的 Babel 目标，再对照启用前后的主包大小。[微信代码包体积优化指南](https://developers.weixin.qq.com/miniprogram/dev/framework/performance/tips/start_optimizeA.html) · [安装与切换](#安装与切换) · [如何验证瘦身效果](#如何验证瘦身效果)

## 为什么需要这个补丁

微信公众平台设置的最低基础库版本规定了小程序的运行要求。macOS 微信开发者工具 Nightly `2.02.2612042` 的 Babel 增强编译固定使用 **Chrome 53 / iOS 8**。后台把最低基础库设置为 `3.0.0` 时，工具也会用这组旧目标编译。 [原版编译目标](targets.cjs#L4)

为了兼容这些旧引擎，Babel 会降级转换更多现代 JavaScript 语法。转换时生成的辅助函数和包装代码会增加 JavaScript 体积，影响主包和分包大小。 [Babel 编译目标说明](https://babeljs.io/docs/babel-preset-env) · [实际打包结果](#一次实际打包结果)

补丁根据你传入的最低基础库版本选择 Babel 目标，让编译器保留该运行环境已支持的语法。兼容目标取自微信官方的 `miniprogram-compat`。输入 `3.0.0` 时，CLI 选取兼容表里不高于它的最近档位 `2.30.0`，得到 **Chrome 86 / iOS 13**。输入超过表中最新档位时，CLI 会提示所用档位，并保留该档的全部目标。 [微信官方 miniprogram-compat 仓库](https://github.com/wechat-miniprogram/miniprogram-compat) · [固定数据快照](https://github.com/wechat-miniprogram/miniprogram-compat/blob/589dcc8a74ad0d84c4300f034a183e14ed2cdfd3/data/browserslist.json)

## 工具栏效果

上传按钮旁显示当前兼容档位，例如 `Target 2.30.0`。悬停可查看实际 Babel 编译目标。点击 Target 按钮可从兼容表的固定档位中选择，也可选择「关闭」恢复工具原始编译目标。选择不同档位后，开发者工具会退出、应用切换并重新打开。此设置对同一开发者工具安装中的小程序项目生效。

## 安装与切换

支持 macOS 微信开发者工具 Nightly **2.02.2612042** 和 **2.02.2612082**，需要 Node.js 22 或以上版本。可从发布页下载 `wechat-devtools-target-0.3.0.tgz`，在下载目录安装。[v0.3.0 安装包](https://github.com/darknessomi/wechat-devtools-target/releases/tag/v0.3.0)

```sh
npm install -g ./wechat-devtools-target-0.3.0.tgz
```

从源码安装时，先在仓库根目录运行 `npm pack`，再运行上面的安装命令。

首次通过命令行安装补丁，之后可在工具栏切换。运行 `enable`、`disable` 或 `restore` 前，先用 ⌘Q 退出微信开发者工具。当前账号需能写入应用目录。已启用旧版补丁时，重新运行 `enable` 或 `disable` 即可升级。

```sh
wechat-devtools-target target 3.0.0
wechat-devtools-target enable --min-lib-version 3.0.0
wechat-devtools-target status
wechat-devtools-target disable
wechat-devtools-target restore
```

默认处理 `/Applications/wechatwebdevtools.app`。如安装位置不同，传 `--app <应用路径>`。脚本首次切换时，将原始 ASAR 备份到工具用户数据目录的 `TargetOptimization/<工具版本>/` 下，并在终端打印完整路径。更新微信开发者工具前，先用当前版本执行 `restore`，逐字节恢复原始 ASAR。

## 编译、预览和上传

1. 保留项目配置中的 `es6: true`、`enhance: true`、`disableSWC: true` 和 `swc: false`。界面里的「将 JS 编译成 ES5」仍用于启用 Babel 增强编译，实际目标由补丁传给 Babel。保留项目已有的 TypeScript、Less 等插件。 [微信项目配置文档](https://developers.weixin.qq.com/miniprogram/dev/devtools/projectconfig.html)
2. 重开微信开发者工具并编译，在模拟器确认首页与相关页面正常渲染。默认路径下的工具已登录、项目窗口已打开时，也可以运行 `wechat-devtools-target compile /absolute/path/to/miniprogram` 来触发内置编译。
3. 通过「预览」生成二维码，按项目原有流程上传开发版。上传前，在微信管理后台核对线上最低基础库大于或等于工具栏显示的兼容档位。

脚本校验工具版本、原始编译目标和 ASAR 备份，替换三个平台的增强编译目标入口。相同目标复用编译缓存，不同目标分别保存。 [编译补丁](patch-archive.cjs) · [工具栏状态](interface-patch.cjs)

## 启动时出现 WebSocket 重复声明

已有项目启用补丁后曾报 `Identifier 'WebSocket' has already been declared`，随后报 `module 'app.js' is not defined`。检查生成代码发现，微信模块包装器有 `WebSocket` 形参，Babel 保留了模块内同名的顶层类。同一函数作用域中的重名导致脚本加载失败。

将类的内部名称改为 `MiniProgramWebSocket`，并用原名导出，已有调用可以继续使用：

```ts
class MiniProgramWebSocket {
  // 原有实现
}

export { MiniProgramWebSocket as WebSocket };
```

遇到同类报错时，对照生成代码的包装器形参与模块顶层声明，改名后重新编译并检查入口是否加载。

## 一次实际打包结果

下表来自同一小程序的两次历史上传。本次用 `3.0.0` 选择编译目标，模拟器基础库为 `3.18.2`，后台显示的线上最低基础库为 `3.1.0`。当时验证了桌面启动、二维码生成和开发版上传。

| 项目 | 此前上传 | 启用后上传 | 减少 | 降幅 |
| --- | ---: | ---: | ---: | ---: |
| 总包 | 5,006 KB | 4,478 KB | 528 KB | 10.5% |
| 主包 | 1,949.0 KB | 1,670.1 KB | 278.9 KB | 14.3% |

### 如何验证瘦身效果

1. 固定同一份业务代码、依赖、开发者工具版本和压缩设置。在原始编译目标下打包，记录主包和总包各自的 KB 数。
2. 在微信公众平台核对项目的线上最低基础库，用该版本启用补丁。运行 `wechat-devtools-target status` 确认实际目标，再用相同流程打包，读取同一位置的两项数值。
3. 用「原主包 KB 数减去新主包 KB 数」计算节省的空间，再除以原主包 KB 数得到降幅。最后在项目仍支持的低版本真机上预览，检查首页能否启动、分包页面能否打开。

## 验证与分发

在源码仓库运行 `npm test` 可验证版本映射、缓存分组与补丁生成，运行 `npm pack` 可在本地生成安装包。GitHub Actions 在推送版本标签后测试、打包并验证安装，再将 `.tgz` 附加到对应的 Release。 [发布工作流](.github/workflows/release.yml)

## 许可证

本项目采用 [MIT 许可证](LICENSE)。兼容表的来源及许可见 [第三方声明](THIRD_PARTY_NOTICES.md)。

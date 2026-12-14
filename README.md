# wechat-devtools-target · 微信小程序主包瘦身工具

如果小程序主包里占空间的是编译后的 JavaScript，`wechat-devtools-target` 可以按线上最低基础库版本调整微信开发者工具内置 Babel 的编译目标，减少为旧引擎生成的代码。编译、预览和上传继续使用微信开发者工具，补丁可以关闭，也可以恢复原始文件。

同一小程序的两次历史上传中，主包从 1,949.0 KB 降至 1,670.1 KB，减少 14.3%。[查看打包记录](#一次实际打包结果)

Reduce WeChat Mini Program bundle size by adjusting the built-in Babel targets in WeChat DevTools to match the minimum supported base library version.

## 为什么需要这个补丁

微信公众平台设置的最低基础库版本规定了小程序的运行要求。macOS 微信开发者工具的 Babel 增强编译在已验证的版本中固定使用 **Chrome 53 / iOS 8**。后台把最低基础库设置为 `3.0.0` 时，工具也会用这组旧目标编译。 [原版编译目标](targets.cjs#L4)

为了兼容这些旧引擎，Babel 会降级转换更多现代 JavaScript 语法。转换时生成的辅助函数和包装代码会增加 JavaScript 体积，影响主包和分包大小。 [Babel 编译目标说明](https://babeljs.io/docs/babel-preset-env) · [实际打包结果](#一次实际打包结果)

补丁根据你传入的最低基础库版本选择 Babel 目标，让编译器保留该运行环境已支持的语法。兼容目标取自微信官方的 `miniprogram-compat`。输入 `3.0.0` 时，CLI 选取兼容表里不高于它的最近档位 `2.30.0`，得到 **Chrome 86 / iOS 13**。输入超过表中最新档位时，CLI 会提示所用档位，并保留该档的全部目标。 [微信官方 miniprogram-compat 仓库](https://github.com/wechat-miniprogram/miniprogram-compat) · [固定数据快照](https://github.com/wechat-miniprogram/miniprogram-compat/blob/589dcc8a74ad0d84c4300f034a183e14ed2cdfd3/data/browserslist.json)

## 工具栏效果

上传按钮旁显示当前兼容档位，例如 `Target 2.30.0`。悬停可查看实际 Babel 编译目标。点击 Target 按钮可从兼容表的固定档位中选择，也可选择「关闭」恢复工具原始编译目标。选择不同档位后，开发者工具会退出、应用切换并重新打开。此设置对同一开发者工具安装中的小程序项目生效。

## 安装与切换

补丁支持版本号大于 `2.02.2608040` 的 macOS 微信开发者工具，需要 Node.js 22 或以上版本。[微信开发者工具官方下载](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)

下载 [v0.3.2 安装包](https://github.com/darknessomi/wechat-devtools-target/releases/download/v0.3.2/wechat-devtools-target-0.3.2.tgz) 后，在下载目录运行以下命令。

```sh
npm install -g ./wechat-devtools-target-0.3.2.tgz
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

补丁在使用 Babel 增强编译时生效。

1. 重开微信开发者工具并编译，在模拟器确认首页与相关页面正常渲染。默认路径下的工具已登录、项目窗口已打开时，也可以运行 `wechat-devtools-target compile /absolute/path/to/miniprogram` 来触发内置编译。
2. 通过「预览」生成二维码，按项目原有流程上传开发版。上传前，在微信管理后台核对线上最低基础库大于或等于工具栏显示的兼容档位。

脚本校验工具版本、原始编译目标和 ASAR 备份，更新三个增强编译入口。只有编译目标和 Unicode 属性正则转换设置都相同时才复用缓存。 [编译补丁](patch-archive.cjs) · [工具栏状态](interface-patch.cjs)

## Android 启动时报 Unicode 正则错误

部分 Android 微信逻辑层无法解析 `/[\p{L}\p{N}]/u`。如果启动日志先出现 `Invalid property name in character class`，随后多个模块报未定义，应先检查首条正则错误。即使尚未调用包含该正则的函数，整段脚本也可能在加载时解析失败。

从 v0.3.2 起，优化目标强制启用 [Babel 的 Unicode 属性正则转换](https://babeljs.io/docs/babel-plugin-transform-unicode-property-regex)，仅处理正则字面量。动态传给 `new RegExp()` 的字符串仍需单独处理。

从旧版升级时，安装新版后退出开发者工具，重新运行 `wechat-devtools-target enable --min-lib-version 3.0.0`（按项目替换版本），再用 `wechat-devtools-target status` 确认已强制转换。重开项目后重新生成预览码，在 Android 真机验证启动。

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
3. 对比两次打包的结果，在项目仍支持的低版本真机上预览，检查首页能否启动、分包页面能否打开。

## 验证与分发

在源码仓库运行 `npm test` 可验证版本映射、缓存分组与补丁生成，运行 `npm pack` 可在本地生成安装包。GitHub Actions 在推送版本标签后测试、打包并验证安装，再将 `.tgz` 附加到对应的 Release。 [发布工作流](.github/workflows/release.yml)

## 许可证

本项目采用 [MIT 许可证](LICENSE)。兼容表的来源及许可见 [第三方声明](THIRD_PARTY_NOTICES.md)。

`wechat-devtools-target` 由项目维护者独立开发和维护。名称中的“微信开发者工具”仅用于说明适配对象。请从微信官方渠道获取开发者工具。本项目的 MIT 许可证仅适用于维护者有权许可的代码。微信开发者工具、相关商标及界面素材的权利归各自权利人所有。第三方兼容数据的来源和许可见 `THIRD_PARTY_NOTICES.md`。

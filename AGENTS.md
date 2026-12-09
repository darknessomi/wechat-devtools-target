# Using wechat-devtools-target

Use this CLI to set the Babel compilation targets for WeChat Mini Programs on macOS. The setting applies to every project built with Babel enhanced compilation in the same WeChat DevTools installation.

## Run the CLI

Use Node.js 22 or later and WeChat DevTools newer than `2.02.2608040`. From this repository, run `node ./cli.cjs` in place of `wechat-devtools-target` in the commands below. For use from other directories, install the release package using the [installation instructions](README.md#安装与切换).

## Select and apply a target

1. Find the project's **minimum base library version** in the WeChat management console. Run `wechat-devtools-target target VERSION` with that value to preview the mapping. For example, `target 3.0.0` selects preset `2.30.0` and targets Chrome 86 and iOS 13. The CLI picks the newest preset at or below the supplied version.
2. Run `wechat-devtools-target status` to inspect the current setting. To apply the mapping, quit DevTools with **Cmd+Q**, then run `wechat-devtools-target enable --min-lib-version VERSION`. The current user needs write access to the app bundle. For a nondefault installation, pass `--app "/path/to/WeChat DevTools.app"` consistently when inspecting, applying, or restoring the setting.
3. Run `wechat-devtools-target status` again and compare its preset and targets with the preview. Reopen the project and compile in DevTools. With the default app and user data paths, a signed-in session, and the project already open, you can also run `wechat-devtools-target compile "/absolute/path/to/project"`. Check that the project launches in the simulator and on a device using a supported base library.

## Switch or restore

After enabling the patch, use the **Target** toolbar menu to switch presets. Selecting a different preset restarts DevTools.

Quit DevTools before running either command below.

- `wechat-devtools-target disable` restores the stock Babel targets and keeps the toolbar control.
- `wechat-devtools-target restore` restores the backed-up original `app.asar` and removes the toolbar control. Use this before updating DevTools.

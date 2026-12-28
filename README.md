# Vapor3D SB3 更新器

纯前端工具，用于在本地迁移 TurboWarp `.sb3` 项目的 Vapor3D opcode 并替换扩展来源。项目文件不会上传。

## 开发与部署

```sh
npm install
npm run dev
npm run build
npm test
```

仓库包含 GitHub Actions Pages 部署工作流。首次部署前，在仓库 **Settings → Pages → Build and deployment** 中选择 **GitHub Actions**。

## Opcode 映射

在根目录 `opcode-migrations.json` 中维护映射。`from` / `to` 是版本号，`map` 是旧 opcode 到新 opcode 的精确映射：

```json
{
  "schemaVersion": 1,
  "extensionId": "vapor3D",
  "migrations": [
    { "from": "5.0.9", "to": "5.1.0", "map": { "old_opcode": "new_opcode" } }
  ]
}
```

当前映射表为空，因此尚无可执行目标版本；补充迁移项后，界面会只开放 CCW API 同时提供的目标版本。版本列表通过 `body.versions` 读取，版本项需包含 `version` 和 `assetUri`（或版本字符串）。

## CCW API 跨域代理

浏览器直接请求 `https://bfs-web.ccw.site/extensions/vapor3D`。如果 API 不允许跨域，需自行配置一个同源代理，再在 `src/main.js` 设置 `PROXY_BASE`（例如 `/api-proxy`）；代理应将该路径转发到 CCW API 并透传响应。不要将第三方公共代理写入应用。

GitHub 内嵌模式下载 `https://github.com/JoyFul721/Vapor3D/releases/download/v{版本}/vapor3d.js`，并在浏览器中编码为 data URL。浏览器安全策略或超大扩展内容可能限制 data URL 的加载。
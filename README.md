# Vapor3D SB3 Updater

## 使用

1. 打开页面，选择或拖入 `.sb3` 文件。
2. 选择当前版本和目标版本。
3. 选择扩展来源（CCW 扩展 URL 或 GitHub JS 内嵌）。
4. 点击「生成更新后的作品」并下载结果。

## 开发命令

```sh
npm install     # 安装依赖
npm run dev     # 启动开发服务器
npm run build   # 构建到 dist/
npm run preview # 本地预览构建结果
npm test        # 运行测试
```

## 部署

推送到 `main` 后会通过 GitHub Actions 部署到 GitHub Pages。

首次使用前，请在仓库 **Settings → Pages → Build and deployment** 中将 **Source** 设为 **GitHub Actions**。

## 配置说明

- `opcode-migrations.json`：维护 opcode 迁移映射。
- 本地开发/预览通过 Vite 代理 `/ccw-api` 访问 CCW API，线上直接请求。
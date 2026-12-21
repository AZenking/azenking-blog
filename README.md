# Ethan Young Blog

Ethan Young 的个人博客与内容归档，基于 Astro 5、React 19 和 Tailwind CSS 4。站点收录文章、短笔记、项目、照片、标签与友链，采用暖纸面衬线风格，支持亮暗双主题和 Giscus 评论。

视觉规范见 [DESIGN.md](DESIGN.md)。项目 fork 自 [Dnzzk2/Litos](https://github.com/Dnzzk2/Litos)，在此之上重构了首页、页头页脚、内容入口、主题与视觉系统。

## 功能

- 文章与笔记归档，支持标签、阅读时间、许可证和相邻内容导航；文章提供目录、阅读进度、本地续读、回到顶部与键盘切换。
- 标签页同时聚合文章与笔记，标签路径统一小写。
- 项目作品集，展示站点与源码链接，零 star/fork 不显示计数。
- 本地照片瀑布流，Astro 生成 720px 缩略图和 1600px Lightbox 大图。
- Pagefind 静态搜索，首次打开时按需加载，支持精确匹配。
- RSS 2.0 与 Atom 1.0 自动生成。
- Giscus 评论、Vercel Analytics、亮暗主题与 reduced-motion 支持。
- Sitemap、robots.txt、canonical、Open Graph、Twitter Card 与 BlogPosting JSON-LD。

## 快速开始

推荐 Node.js 20+ 和 pnpm 11。

```bash
pnpm install
pnpm dev
```

开发地址为 `http://localhost:4321`。

```bash
pnpm build
pnpm preview
```

## 脚本

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 启动开发服务器 |
| `pnpm check` | Astro 类型与模板检查 |
| `pnpm lint` | Biome lint |
| `pnpm format` | Biome 格式化并修复可安全修复的问题 |
| `pnpm format:check` | Biome 格式与 lint 检查 |
| `pnpm build` | Astro 检查、静态构建、Pagefind 索引 |
| `pnpm preview` | 预览 `dist` |

## 目录

```text
.
├── astro.config.ts
├── content/
│   ├── posts/<slug>/index.md
│   ├── notes/<slug>/index.md
│   └── projects/<slug>/index.md
├── plugins/
├── public/
│   ├── fonts/
│   ├── giscus/
│   ├── js/theme.js
│   └── rss/
├── src/
│   ├── assets/photos/
│   ├── components/
│   ├── layouts/
│   ├── lib/
│   ├── pages/
│   ├── styles/
│   ├── config.ts
│   ├── content.config.ts
│   └── types.ts
└── DESIGN.md
```

## 配置

站点信息、页面文案、评论、分析、社交链接和友链集中在 `src/config.ts`。

- `SITE`：标题、描述、域名、语言、作者、默认 OG 图片。
- `POSTS_CONFIG` / `TAGS_CONFIG` / `PROJECTS_CONFIG` / `PHOTOS_CONFIG`：页面文案。
- `COMMENT_CONFIG`：Giscus 仓库、分类与映射配置。
- `ANALYTICS_CONFIG`：Vercel Analytics 组件默认启用，第三方脚本按开关加载。
- `FRIEND_LINKS` / `SOCIAL_LINKS`：友链与社交链接。

Giscus 配置使用仓库 ID 与分类 ID，不需要 GitHub OAuth 客户端密钥。部署时确保 `COMMENT_CONFIG.giscus` 的仓库和分类可用。

## 内容写作

文章位于 `content/posts/<slug>/index.md`：

```md
---
title: '文章标题'
description: '用于列表、SEO 与订阅源的摘要。'
pubDate: 2026-03-20
updatedDate: 2026-03-20
tags: ['Tech', 'Frontend']
cover: assets/cover.png
draft: false
---

正文内容。
```

`draft: true` 的内容不进入列表、归档、标签或订阅源。`ogImage` 可覆盖默认分享图，`comment: false` 可关闭单篇评论。正文图片使用相对 `assets/` 或 `images/` 路径。

笔记位于 `content/notes/<slug>/index.md`，字段与文章一致。项目位于 `content/projects/<slug>/index.md`，使用 `name`、`description`、`website`、`githubUrl`、`type`、`star`、`fork` 等字段。

照片资源放在 `src/assets/photos/`，在 `src/lib/photos.ts` 中导入并加入 `PhotosList`。每张照片填写 `src`、`alt` 和 `variant`，宽高由图片元数据读取。

## 样式与资源

- 全局样式位于 `src/styles/global.css`，文章样式位于 `src/styles/markdown.css`。
- 文章与笔记详情页按需引入 markdown、LQIP 与 GitHub Card 样式。
- 图标通过 `@iconify-json/ri`、`@iconify-json/mdi` 和 `@iconify-json/material-symbols` 按需生成，不打包全量图标库。
- Tailwind 扫描排除 `.claude`，避免注释中的示例类名触发图标集警告。
- 文章动图使用 MP4，避免 GIF 在构建时被静态图片优化膨胀。

## 部署

静态产物输出到 `dist/`，可部署到 Vercel、Netlify、Cloudflare Pages 或任意静态托管服务。

```text
Build command: pnpm build
Output directory: dist
```

## 许可证

MIT License，详见 [LICENSE](LICENSE)。

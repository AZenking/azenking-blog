# Design System — Warm Paper Editorial

## 1. Direction

本站采用暖纸面编辑部风格。衬线标题与正文承载内容，GeistMono 处理导航、日期、标签和代码，琥珀色只用于链接、选中态与少量强调。设计目标是让长文与影像归档安静、易读，同时保留明确的交互反馈。

亮暗双主题由 `public/js/theme.js` 切换，在 `html` 上添加 `.light` 或 `.dark`。初始主题色为暗色 `#0d0d0d`，页面加载后 `theme-color` 随主题更新。

## 2. Tokens

颜色定义在 `src/styles/global.css`。内容区使用 `--article-*`，导航与搜索等框架组件使用 `--theme-*`，Tailwind 语义色通过 `--color-*` 桥接。两套表面色分别服务于纸面内容和站点框架，不互相覆盖。

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--article-paper` | `#fbfaf8` | `#0d0d0d` | 内容画布 |
| `--article-ink` | `#1f1f1d` | `#e8e4dc` | 主文字 |
| `--article-soft` | `#67635e` | `#9c968d` | 次要文字 |
| `--article-rule` | 12% ink | 12% ink | 分割线 |
| `--article-accent` | `#8f6b42` | `#b78c58` | 焦点与链接强调 |
| `--brand` | `#f5a623` | `#ffc94d` | Hover 与激活态 |

链接下划线与选区使用 `color-mix(in srgb, currentColor …, transparent)`，在两种主题下都保留对比度。焦点环使用 `--article-accent`。

## 3. Typography

- `--font-editorial`：Georgia、Times New Roman、Noto Serif SC、Source Han Serif SC、Songti SC、STSong、SimSun、serif。用于首页、归档标题、文章正文与标题。
- `--font-geist-mono`：GeistMono 与系统等宽回退。用于导航、元信息、标签和代码。
- `--font-sans`：Geist 与系统无衬线回退。用于工具类与界面文字。

首页与归档主标题为 `clamp(2.5rem, 5vw, 3.25rem)`。文章标题为桌面 `44–50px`、移动 `28–36px`，行高至少 `1.18`；摘要使用次要文字色与常规字重。正文保持 `1.82` 行高，元信息使用较小字号与轻微字间距。大写转换仅用于少量英文元信息，不用于中文正文。

## 4. Layout

- 全站内容宽度：`--content-width: 48rem`；文章正文、页头与封面收敛为 `44rem`。
- 归档、标签与照片页使用 `fullWidth` 外层，内部限制为 48rem。
- 文章与笔记使用共享的 `.magi-article` 结构。
- 文章、笔记、项目归档共用 `src/components/base/Archive.astro`，统一样式、年份水印和进入视口动画。
- 照片页使用 CSS 多列瀑布流，缩略图宽 720px，Lightbox 大图宽 1600px，尺寸来自实际图片元数据。

主要响应式断点为 640px、760px、860px 和 1024px，分别服务导航折叠、归档间距、页头与多列照片。移动端保留至少 40px 的点击区域。

## 5. Components

- **Header / Footer**：文字导航、主题切换、搜索与社交链接。搜索支持 `Ctrl+K` 和 `Cmd+K`。
- **Article**：衬线正文、封面、标签、许可证、上下篇与 Giscus 评论。相邻导航左侧为较新内容，右侧为较早内容，支持 `Shift + ←/→` 切换。
- **Reading tools**：至少三个正文标题的文章显示目录；桌面右侧 sticky 目录随阅读高亮，移动端折叠在正文上方。顶部显示阅读进度，支持回到顶部与按文章保存本地阅读位置。
- **Technical content**：Mermaid 随亮暗主题重绘，宽图横向滚动并可打开原生对话框缩放；代码块与正文同宽，显示语言或文件名、复制按钮并支持高亮行；表格保留衬线中文并在窄屏横向滚动。
- **Media**：横向封面高度为 `36vh`，竖图封面为 `75vh`，不强制去色；正文图最高 `75vh`，图注来自图片标题，图片支持 Lightbox。技术截图使用 `noDarken` 保留原色。
- **Archive**：年份分组、描边年份水印、细分隔线列表。Hover 将标题变为琥珀色，不用位移。
- **Tags**：文章与笔记统一聚合，标签路径使用小写规范化名称。
- **Photos**：缩略图按需生成，可见时加载 React 交互，Lightbox 支持键盘方向键与 Escape。
- **Search**：Pagefind 仅在首次打开搜索时加载，精确匹配状态保存在 localStorage。
- **Background**：首页保留低对比 Threads WebGL 背景，不可见或后台时停止渲染，并支持 reduced-motion。

## 6. Depth and Motion

纸面层次靠背景微差、1px 分割线、留白和字号建立。搜索浮层、页头菜单与少量标签允许小圆角和阴影，正文列表不使用卡片。照片与代码块允许局部圆角。

动效包括归档项淡入、页面过渡、背景脉冲和首页文字输入。所有动效尊重 `prefers-reduced-motion`。Threads 在 WebGL 创建失败时静默降级。

## 7. Content Rules

1. 标题与正文优先使用 editorial 字体，命令、日期和标签使用 mono。
2. 强调色保持克制，不在长段落中连续使用。
3. 图片必须提供准确宽高或由图片元数据推导，避免布局偏移。
4. 动图优先使用 MP4 `<video autoplay loop muted playsinline>`，不将 GIF 交给 Sharp 静态优化。
5. 代码块使用 Expressive Code 支持的语言，未知语言会回退并产生构建警告。
6. 新增页面复用 Archive 或 Article 结构，不复制样式与 reveal 脚本。

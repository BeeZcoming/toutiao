# 寰宇中文报

基于 **GitHub Actions + GitHub Pages** 的自动新闻聚合刊：定时抓取公开 RSS → 去重、来源分级、分类评分 → **逐篇抓取原文正文** → 生成报纸式静态站点 → 自动部署。零服务器、零数据库，公共仓库免费。

> 本站**抓取并展示原文正文纯文本**，已超出「标题索引」范围，属于对他人作品的转载/复制使用。上线前请务必阅读「内容边界与合规」。

---

## 一、5 步上线

1. **建仓库**：GitHub 新建**公开**仓库，把本目录全部文件推上去：
   ```bash
   git init && git add . && git commit -m "init: 寰宇中文报" && git push -u origin main
   ```
2. **开启 Pages**：`Settings → Pages → Build and deployment → Source` 选 **GitHub Actions**（不是「Deploy from a branch」）。选完站点才真正建立，否则 `configure-pages` 会报 `Get Pages site failed... Not Found`。
3. **检查环境白名单**：`Settings → Environments → github-pages → Deployment branches and tags` 里要有 `main`（删掉 `master` / `gh-pages` 残留规则）；同时确认无 `Required reviewers` / `Wait timer`。否则会报 `Branch "main" is not allowed to deploy...`。
4. **手动跑一次**：`Actions → 全球中文新闻聚合与部署 → Run workflow`，访问 `https://<用户名>.github.io/<仓库名>/`。
5. **看健康报告**：打开 `.../data/health.json`，或在 Actions 日志里看源存活率与正文抓取成功率。

> 公共仓库的标准托管 runner 免费；私有仓库 Free 版 2000 分钟/月，建议保持公开。

---

## 二、目录结构

```
.
├── src/
│   ├── sources.py        # 源列表 + 分类关键词 + 来源权重（最常改）
│   ├── fetcher.py        # RSS 并发抓取 / 解析去重 / 评分 / 正文抓取
│   └── build.py          # 归档 JSON + 生成报纸式站点与文章页 + rss.xml
├── frontend/             # 纯 HTML + CSS + Vanilla JS，零框架
│   ├── index.html / archive.html / about.html
│   ├── article-template.html   # 详情页模板（{{占位符}} 由 build.py 替换，含手机底栏）
│   ├── css/style.css           # 报纸铅字排版 + 四档字体 + 手机底栏
│   └── js/shell.js / main.js / archive.js / article.js
│                              # 全站固定顶栏 / 头版 / 往期 / 详情页听报
├── content/data/         # 轻量归档（Git 持久化，不含正文）
│   ├── news.json / archive.json / health.json
│   └── daily/YYYY-MM-DD.json
├── dist/                 # 站点产物（CI 生成，已 gitignore）
│   ├── index.html / archive.html / about.html / rss.xml
│   ├── article/<id>.html      # 逐篇正文页
│   └── data/
│       └── reading.json       # 读报模式用的纯文本正文（只发站点，不进 Git）
└── .github/workflows/news.yml  # build + deploy 双 job
```

数据流：`SOURCES → RSS 并发抓取 → 去重/分类/评分 → 正文抓取（纯文本段落）→ 轻量归档 + 文章页 → dist/ → deploy-pages`。

**正文不进 Git**：`content/data/` 只存标题、摘要、链接、分类等轻量字段；每篇正文渲染成 `dist/article/<id>.html` 随当期站点发布。这样归档回推不会把仓库撑爆，也避免正文永久留在提交历史里。

---

## 三、配置说明

| 想改什么 | 改哪里 |
|---|---|
| 增删新闻源、权重、地区 | `src/sources.py` 的 `SOURCES` |
| 分类关键词 / 重要性高信号词 | `src/sources.py` 的 `CATEGORIES` / `IMPORTANCE_KEYWORDS` |
| 更新频率 | `.github/workflows/news.yml` 的 `cron`（**UTC**，避开整点） |
| 摘要长度 / 关闭摘要 | `build.py --summary-limit 120`；设为 `0` 完全不生成 |
| **关闭正文抓取**（退回索引站） | `--no-content` |
| **关闭原文配图**（纯文字刊） | `--no-images` |
| 正文篇数上限 | `--content-limit 200`（CI 默认），`0` = 不限 |
| 正文并发 / 超时 / 单篇字数 | `--content-concurrency` / `--content-timeout` / `--content-max-chars` |
| 正文容器选择器 | `src/fetcher.py` 的 `CONTENT_SELECTORS` / `DROP_TAGS` |
| 入选门槛 / 归档保留 | `--min-score 6.0` / `--days 180` |
| RSS 站点地址 | `--site-url https://你的域名/` |

本地预览（无需网络，演示样张）：
```bash
pip install -r requirements.txt
python src/build.py --demo
cd dist && python -m http.server 8080     # http://localhost:8080
```
本地真实抓一次：`python src/build.py --content-limit 30 --content-concurrency 4`。

---

## 四、头版、详情页与听报

**没有单独的读报/听报入口**：头版点任意条目（标题、缩略图、整块卡片或「阅读全文 →」）进入该篇详情页，详情页里才选择 `🎧 听报`。这样报头保持干净，首页是纯粹的报纸版面。

### 头版（大气版式）

- 大刊名 + 双线报头、居中头条（大字号标题 + 宽幅配图 + 导语 + 右侧竖线元信息栏）
- 「各版要目」用加粗双线版口和 24px 栏目标题，疏朗模式两栏、48px 栏距、19.5px 条目标题，隐去时间与重要度等次要信息
- **疏朗 / 紧凑** 切换、**字体** 下拉、**夜读** 都在报头；搜索、来源/地区筛选、排序、分类 chips 保留
- **搜索**：范围为标题、摘要、来源与正文全文；命中词高亮，正文命中显示上下文片段；`/` 或 `Ctrl/⌘+K` 聚焦，`Esc` 清空
- `dist/data/reading.json` 在构建时生成正文纯文本，**只发站点、不写入 Git 归档**，用于头版全文检索的正文命中片段

### 详情页

每篇是独立静态页 `dist/article/<id>.html`，由 `build.py` 从 `article-template.html` 渲染，带上一篇/下一篇链接、本期顺序与总篇数。顶部工具条含：翻篇、本期目录、字号、字体、`▶ 朗读`、`🎧 听报`、暂停/停止、语速、音色、连读、定时。

- **字体选择**：报头/工具条/手机底栏都有下拉，四档 **宋体（默认报纸感）/ 黑体 / 楷体 / 系统**，切换 `--serif` 与 `--sans`，正文与控件同步，选择记在 localStorage，全站（含头版、往期、刊例）共用。
- **字号**：`A− / A＋` 五档（16.5 / 18 / 20 / 22 / 25px），同样本地记忆。
- **朗读队列严格只读「标题 → 正文段落」**：`article.js` 只从 `.article-title` 和 `.article-body p` 取文本，摘要、来源、原文链接、图注、版权说明一概不进朗读队列。标题作为第 0 块，读完立刻进正文。
- `reading.json` 请求失败不影响阅读，详情页正文是构建时写进 HTML 的。

### 听报（Web Speech API）

用浏览器原生 `speechSynthesis`，文本只在本机合成，**不上传、不要 API Key、不引入第三方服务**。点详情页 `🎧 听报` = 进入沉浸态 + 自动开读 + 默认开启连读 + 尝试屏幕常亮；再点一次结束。

- **分段朗读**：按中文标点切成 ≤110 字短块依次读，规避 Chrome 长文本约 15 秒中断；估算时长兜底，部分移动浏览器不触发 `onend` 也能继续。
- **听读同步**：当前段落高亮（左侧红边 + 浅底）并滚到视口中部；点正文任一段可从该段起读，选中文字时不会误触。
- **连读完整期**：静态站没有 SPA 路由，一篇读完跳到下一篇 HTML，用 `sessionStorage` 标记自动续播；浏览器若要求再次用户手势，会显示「再点一次 ▶ 朗读」提示。本期读完给出结束提示。
- **音色 / 语速**：优先 `zh-CN` 音色，监听 `voiceschanged` 刷新下拉；语速 0.8× ~ 1.4× 本地记忆。
- **定时停止**：15 / 30 / 60 分钟，到点停读并提示，状态栏显示剩余分钟。
- **自动停读**：翻篇、回头版、页面切后台、定时到点、离开页面都会停止或暂停，绝不在后台继续发声。Wake Lock 需 HTTPS（Pages 满足），不支持时静默降级。
- **快捷键**：`← →` 翻篇、`空格` 暂停、`L` 朗读、`H` 听报、`K` 暂停、`S` 停止、`Esc` 退出听报或回头版。
- 不支持该 API 时禁用控件并提示；不同系统中文音色与后台行为差异属浏览器能力差异。

### 手机端（≤560px）

**所有按钮都在固定底部拇指栏**，桌面工具条整体隐藏，页面顶部不再有操作区：

- 第一行（主操作）：`🎧 听报` / `⏸` / `■` / `连读` / 语速，390px 内完整可见
- 第二行（阅读操作）：`←` / `→` / `A−` / `A＋` / 字体 / 本期目录 / 定时 / 头版，超宽部分横向滑动
- 最下一行显示朗读状态与「第 N / M 篇」；触控目标 ≥44px，`env(safe-area-inset-bottom)` 适配全面屏，正文与页脚自动留出 150px 底部空间
- 头版窄屏单栏、疏朗密度下加大行距字号；夜读、字体、字号、语速、连读状态均本地记忆

### 固定顶栏、回到顶部与其它体验细节

PC 与手机端共用一条**固定顶栏**（`#site-bar`，`position: fixed`），由 `shell.js` 负责滚动状态：

- 顶栏内容：刊名、头版/往期/刊例/RSS、字体下拉、疏朗（仅头版）、夜读。滚动时始终可见，加轻微阴影区分层次；`body` 自动留出 `--bar-h` 高度，`html` 设 `scroll-padding-top`，锚点跳转不会被遮住。
- **回到顶部**：右下角浮动圆钮，滚动超过 400px 才出现，平滑滚回顶部（不自动聚焦搜索框，避免手机弹键盘）；`Home` 键同效。手机详情页会把按钮抬高到底栏之上，避免被拇指栏压住。
- **页面阅读进度条**：顶栏底部 2px 红线，显示整页滚动百分比；与详情页的「本篇朗读进度条」是两条独立指示。
- **听报沉浸态**：固定条只留刊名与字体/夜读偏好，导航链接收起，减少干扰。
- 窄屏顶栏压缩为单行（刊名 13.5px、导航横滑、RSS 收起、疏朗切换隐藏默认疏朗），触控目标保持 ≥44px。

其它几处针对性改进：

| 改进 | 说明 |
|---|---|
| **返回头版不丢位置** | `sessionStorage` 记住检索词、分类、来源/地区、排序与滚动位置；点进详情页再返回时自动恢复，不会从头翻起 |
| **空结果一键清除** | 无命中时给出「清除全部筛选」按钮，重置所有条件并把检索区滚回视野 |
| **手机左右滑动翻篇** | 在正文区域左滑下一篇 / 右滑上一篇（水平 >90px、垂直 <70px、900ms 内），避开按钮/下拉与文字选择；首次打开提示一次手势 |
| **可访问性** | `:focus-visible` 焦点描边、`prefers-reduced-motion` 下关闭平滑滚动与过渡、`scroll-padding-top` 锚点补偿 |
| **降级兜底** | `requestAnimationFrame` / `sessionStorage` 不可用时静默降级，不影响主流程 |

## 五、原文配图（可选）

**可以引用，但本站只做「热链引用」，不下载图片文件**，且默认可一键关闭。

| 档位 | 做法 | 风险 |
|---|---|---|
| **热链（默认）** | 记录原图 HTTPS 地址，前端 `<img src>` 直接引用 | 最低：不产生副本，但仍是展示他人作品 |
| **下载到 dist** | 抓图存到站点产物 | 明确构成复制，且撑大站点、触碰 Pages 1GB 上限，**未实现、不建议** |
| **关闭** | `--no-images` | 回到纯文字刊 |

图片地址来自 RSS 的 `media:content` / `media:thumbnail` / `enclosure` / 摘要内 `<img>`，正文抓取时若仍为空则补文章页 `og:image` / `twitter:image`；只收 `https://`，避免 Pages 混合内容被拦。所有 `<img>` 带 `loading="lazy"`、`referrerpolicy="no-referrer"`，**防盗链或加载失败时整块隐藏**，不留破图；图片下方固定标注「图片来源：某某 · 版权归原媒体所有，本站不缓存图片」。头版头条用宽幅图、条目用小缩略图、读报与文章页用正文图，均带报纸式灰度微褐滤镜（只影响显示，不改文件）。`health.json` 的 `content.images` / `image_mode` 记录每期配图覆盖数。

⚠️ 合规提醒：摄影作品、图表、美术作品同样受著作权保护，**热链只是避免了「制作副本」，不等于取得授权或免除署名义务**。源站可通过防盗链、Referer 策略或改 URL 让图片失效，这是正常现象；不希望展示时随时用 `--no-images` 关闭。热链还会让访客浏览器直接向源站发起图片请求（虽已设 no-referrer），属第三方资源加载，介意隐私者请关闭。

## 六、正文抓取怎么工作

`fetcher.enrich_content()` 复用同一个 `aiohttp` session，对入选条目按重要度顺序并发请求原文链接：

1. 用 BeautifulSoup 移除 `script/style/nav/header/footer/aside/...`
2. 按 `article → main → [itemprop=articleBody] → 常见正文 class` 顺序找容器，取其中 `<p>/<h2>/<h3>` 文本
3. 段落太少时回退到按行切分的纯文本，过滤短句与重复段
4. 单篇按 `--content-max-chars` 截断并标注「正文已截断，请见原文」
5. 单篇失败只标记 `content_ok: false`，文章页显示**明确的降级提示 + 原文链接**，不会用摘要冒充正文

因此正文是**纯文本段落**，不含源站 HTML、样式、图片，也不改写文字。源站改版时改 `CONTENT_SELECTORS` 即可；`health.json` 的 `content` 字段记录每期 `requested / ok / failed`。

> 抓正文会显著增加单次构建时长（CI 已设 `timeout-minutes: 30`，并限制 200 篇 / 8 并发 / 10 秒超时）。反爬严格的源会稳定降级，属正常现象。

---

## 七、数据源维护

- 中文国际媒体这批 `feedx.net` 地址来自社区项目 [awesome-newsCN-feeds](https://github.com/RSS-Renaissance/awesome-newsCN-feeds) 的 OPML，属**第三方中转**，可能随时下线或改版。
- 标注「需自检」的公开 feed 以 `health.json` 的 `status` 为准，长期 `failed` / `empty` 的源直接关掉。
- 没有官方 RSS 的站点可用 [RSSHub](https://github.com/DIYgod/RSSHub) 生成路由，建议自架实例。
- 若某次抓取一条都没拿到，构建会**沿用上次归档数据**并标记 `stale: true`，页面顶部显示提示、当日不写伪归档；失败明细记在 `health.json`。
- Pages 已发布站点上限 1GB、源仓库建议 ≤1GB、月带宽软限 100GB。逐篇正文页会让 `dist/` 变大，必要时调小 `--content-limit` 与 `--content-max-chars`。

⚠️ 源集体失效的典型症状是「站点只剩一家媒体、且是英文」——README 宣称多少源没有意义，请**以线上 `health.json` 和实际条目为准**。

---

## 八、内容边界与合规（上线前必读）

1. 互联网媒体转载他人作品，依法须**经著作权人许可并支付报酬**，并指明作者姓名、作品名称及作品来源；只有「单纯事实消息」不受著作权法保护，含独创性劳动的消息、通讯、特写、报道均不在此列。**抓取并公开展示正文已构成转载/复制使用，不再是单纯索引。**
2. 《互联网新闻信息服务管理规定》要求转载遵守著作权法规、健全信息发布审核等制度；网信部门通报的典型违规中包含「发布国际时事信息未标注来源、无法溯源」。
3. 本项目采取的技术约束：**不改写标题、不改写正文、不洗稿、不缓存原文图片**；每篇文章页顶部标注来源、发布时间、原始 URL，正文前后重复署名与版权声明；RSS `<source>` 强制署名。请勿移除这些标注。
4. GitHub Pages 的使用限制不允许作为免费 Web 托管运行在线业务、电商或商业 SaaS。本项目应保持**非商业、技术演示性质**，不挂广告变现、不提供新闻采编服务。面向国内公开提供新闻信息服务或商业化前，需另行评估资质、备案与授权。
5. 新闻内容版权归原作者及原媒体所有，项目代码的 MIT 许可**不覆盖新闻内容**。权利方不希望被收录，提 issue 即可从 `SOURCES` 移除。
6. 正文自动采集、未经人工逐条核实，可能因源站改版、反爬或截断出现缺漏、错排；重大信息请点击原文链接交叉验证。

---

## 九、已知限制与排查

| 症状 | 原因 | 处理 |
|---|---|---|
| `Get Pages site failed ... Not Found` | Pages 站点尚未创建 | `Settings → Pages → Source` 选 GitHub Actions，或管理员 `POST /repos/{o}/{r}/pages -d '{"build_type":"workflow"}'` |
| `Branch "main" is not allowed to deploy...` | `github-pages` 环境分支白名单不含 main | `Settings → Environments → github-pages` 放行 main |
| `! [rejected] main -> main (fetch first)` | 归档回推与远端分叉 | workflow 已做 `git fetch` + `rebase` + 失败降级，不会阻断发布 |
| `configure-pages` 成功但站点 404 | CDN 传播 | 通常 2 分钟内恢复 |

其它限制：`schedule` 最短每 5 分钟一次、按 UTC 在默认分支最新提交上触发，平台高负载时可能延迟或丢弃；公共仓库 60 天无活动会禁用计划任务（偶尔手动 Run workflow 即可）；纯静态站点没有全文检索后端、用户系统、评论与后台审核。

---

## 十、后续可扩展

- 加 `--site-url` 并在 `about.html` 放联系信息
- 用 LLM 生成「每日简报」段落（只做概括、不复制原文表达）
- 给正文页加话题聚类与「相关报道」栏
- Cloudflare Workers 定时触发 + KV 做准实时同步

## 许可

代码 MIT；新闻内容版权归各原作者及原媒体所有，详见 `LICENSE` 与「内容边界与合规」。

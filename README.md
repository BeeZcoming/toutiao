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
│   ├── article-template.html   # 文章页模板（{{占位符}} 由 build.py 替换）
│   ├── css/style.css           # 报纸铅字排版
│   └── js/main.js / archive.js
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

## 四、读报与检索

站点有两个视图，用报头下方的 **头版 / 读报** 切换，避免同屏信息过密：

| 视图 | 用途 |
|---|---|
| **头版** | 头条 + 三栏（疏朗模式下两栏）要目、分类 chips、筛选与排序 |
| **读报** | 一次只显示一篇：大标题、来源署名、原文链接、完整正文段落；`← →` 翻页、`Esc` 回头版 |

- **疏朗 / 紧凑**：默认疏朗，减少栏数、放大行距与字号、隐去时间与重要度等次要元信息；点击报头「疏朗」可切换，选择记在浏览器本地。
- **字号**：读报视图工具栏 `A− / A＋` 四档调节（17 / 18 / 20 / 22px），夜间模式联动。
- **搜索**：检索范围包含**标题、摘要、来源与正文全文**；命中词高亮，正文命中时显示上下文片段，并在「各版要目」栏显示命中条数。按 `/` 或 `Ctrl/⌘+K` 聚焦搜索框（在读报视图按下会先回头版），`Esc` 清空检索或退出读报。
- **联动**：读报翻页集合就是当前筛选/搜索结果，先搜再读报可逐篇翻阅命中条目；条目上的「读报 →」按钮会在结果中定位该篇。
- 读报数据 `dist/data/reading.json` 在构建时生成，含每篇纯文本段落，**随站点发布但不写入 Git 归档**；请求失败时自动降级为按 `news.json` 渲染（只有摘要）。

### 浏览器朗读（TTS）

用浏览器原生 **Web Speech API**（`speechSynthesis`），文本只在本机合成，**不上传、不调用任何第三方服务、不需要 API Key**。控件在读报工具条：`▶ 朗读 / ⏸ / ■ / 语速 / 音色`；`空格` 可暂停或继续，`← →` 翻页，`Esc` 回头版。

- **分段朗读**：按中文标点把正文切成 ≤110 字的短块依次朗读，规避 Chrome 长文本约 15 秒后中断的问题；带估算时长兜底，部分移动浏览器不触发 `onend` 也能继续。
- **听读同步**：正在朗读的段落高亮（左侧红边 + 浅底），并自动滚动到视口中部。
- **点击段落**：点正文任一段可从该段开始朗读；选中文字时不会误触，方便复制。
- **自动音色**：优先挑 `zh-CN` 中文音色；`getVoices()` 异步返回，已监听 `voiceschanged` 刷新下拉。语速（0.8× ~ 1.4×）记在浏览器本地。
- **自动停读**：翻页、切回头版、检索条件变化、页面切到后台、离开页面都会停止或暂停朗读，不会在后台继续发声。切后台只暂停，回来点「继续」恢复（移动浏览器后台恢复不可靠，不做自动续读）。
- 不支持该 API 的浏览器会禁用控件并给出提示；iOS Safari 要求首次 `speak()` 发生在用户点击的同步调用栈内，代码已按此实现。
- 不同系统的中文音色、语速、后台行为差异较大，属浏览器能力差异，不是站点故障。

### 手机端

- 窄屏（≤560px）朗读控件收进**固定底部拇指栏**：主按钮、暂停、停止、语速、状态，触控目标 ≥44px，含 `env(safe-area-inset-bottom)` 适配全面屏；正文与页脚自动留出底部空间，不被遮挡。
- 顶部读报工具条在窄屏可横向滑动，隐藏次要分隔线与音色下拉，只留翻页、字号、回头版。
- 头版在窄屏单栏、疏朗密度下加大行距与字号；夜间模式与字号设置均本地记忆。

## 五、正文抓取怎么工作

`fetcher.enrich_content()` 复用同一个 `aiohttp` session，对入选条目按重要度顺序并发请求原文链接：

1. 用 BeautifulSoup 移除 `script/style/nav/header/footer/aside/...`
2. 按 `article → main → [itemprop=articleBody] → 常见正文 class` 顺序找容器，取其中 `<p>/<h2>/<h3>` 文本
3. 段落太少时回退到按行切分的纯文本，过滤短句与重复段
4. 单篇按 `--content-max-chars` 截断并标注「正文已截断，请见原文」
5. 单篇失败只标记 `content_ok: false`，文章页显示**明确的降级提示 + 原文链接**，不会用摘要冒充正文

因此正文是**纯文本段落**，不含源站 HTML、样式、图片，也不改写文字。源站改版时改 `CONTENT_SELECTORS` 即可；`health.json` 的 `content` 字段记录每期 `requested / ok / failed`。

> 抓正文会显著增加单次构建时长（CI 已设 `timeout-minutes: 30`，并限制 200 篇 / 8 并发 / 10 秒超时）。反爬严格的源会稳定降级，属正常现象。

---

## 六、数据源维护

- 中文国际媒体这批 `feedx.net` 地址来自社区项目 [awesome-newsCN-feeds](https://github.com/RSS-Renaissance/awesome-newsCN-feeds) 的 OPML，属**第三方中转**，可能随时下线或改版。
- 标注「需自检」的公开 feed 以 `health.json` 的 `status` 为准，长期 `failed` / `empty` 的源直接关掉。
- 没有官方 RSS 的站点可用 [RSSHub](https://github.com/DIYgod/RSSHub) 生成路由，建议自架实例。
- 若某次抓取一条都没拿到，构建会**沿用上次归档数据**并标记 `stale: true`，页面顶部显示提示、当日不写伪归档；失败明细记在 `health.json`。
- Pages 已发布站点上限 1GB、源仓库建议 ≤1GB、月带宽软限 100GB。逐篇正文页会让 `dist/` 变大，必要时调小 `--content-limit` 与 `--content-max-chars`。

⚠️ 源集体失效的典型症状是「站点只剩一家媒体、且是英文」——README 宣称多少源没有意义，请**以线上 `health.json` 和实际条目为准**。

---

## 七、内容边界与合规

1. 互联网媒体转载他人作品，依法须**经著作权人许可并支付报酬**，并指明作者姓名、作品名称及作品来源；只有「单纯事实消息」不受著作权法保护，含独创性劳动的消息、通讯、特写、报道均不在此列。**抓取并公开展示正文已构成转载/复制使用，不再是单纯索引。**
2. 《互联网新闻信息服务管理规定》要求转载遵守著作权法规、健全信息发布审核等制度；网信部门通报的典型违规中包含「发布国际时事信息未标注来源、无法溯源」。
3. 本项目采取的技术约束：**不改写标题、不改写正文、不洗稿、不缓存原文图片**；每篇文章页顶部标注来源、发布时间、原始 URL，正文前后重复署名与版权声明；RSS `<source>` 强制署名。请勿移除这些标注。
4. GitHub Pages 的使用限制不允许作为免费 Web 托管运行在线业务、电商或商业 SaaS。本项目应保持**非商业、技术演示性质**，不挂广告变现、不提供新闻采编服务。面向国内公开提供新闻信息服务或商业化前，需另行评估资质、备案与授权。
5. 新闻内容版权归原作者及原媒体所有，项目代码的 MIT 许可**不覆盖新闻内容**。权利方不希望被收录，提 issue 即可从 `SOURCES` 移除。
6. 正文自动采集、未经人工逐条核实，可能因源站改版、反爬或截断出现缺漏、错排；重大信息请点击原文链接交叉验证。

---

## 八、已知限制与排查

| 症状 | 原因 | 处理 |
|---|---|---|
| `Get Pages site failed ... Not Found` | Pages 站点尚未创建 | `Settings → Pages → Source` 选 GitHub Actions，或管理员 `POST /repos/{o}/{r}/pages -d '{"build_type":"workflow"}'` |
| `Branch "main" is not allowed to deploy...` | `github-pages` 环境分支白名单不含 main | `Settings → Environments → github-pages` 放行 main |
| `! [rejected] main -> main (fetch first)` | 归档回推与远端分叉 | workflow 已做 `git fetch` + `rebase` + 失败降级，不会阻断发布 |
| `configure-pages` 成功但站点 404 | CDN 传播 | 通常 2 分钟内恢复 |

其它限制：`schedule` 最短每 5 分钟一次、按 UTC 在默认分支最新提交上触发，平台高负载时可能延迟或丢弃；公共仓库 60 天无活动会禁用计划任务（偶尔手动 Run workflow 即可）；纯静态站点没有全文检索后端、用户系统、评论与后台审核。

---

## 九、后续可扩展

- 加 `--site-url` 并在 `about.html` 放联系信息
- 用 LLM 生成「每日简报」段落（只做概括、不复制原文表达）
- 给正文页加话题聚类与「相关报道」栏
- Cloudflare Workers 定时触发 + KV 做准实时同步

## 许可

代码 MIT；新闻内容版权归各原作者及原媒体所有，详见 `LICENSE` 与「内容边界与合规」。

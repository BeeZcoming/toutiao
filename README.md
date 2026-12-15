# 寰宇中文报

基于 **GitHub Actions + GitHub Pages** 的自动新闻聚合刊：定时抓取公开 RSS → 去重、来源分级、分类评分 → **同题聚类** → **逐篇抓取原文正文** → 生成报纸式静态站点 → 自动部署。**每天 4 期**（北京时间 08:17 / 12:17 / 18:17 / 22:17）。零服务器、零数据库，公共仓库免费。

> 本站**抓取并展示原文正文纯文本**，已超出「标题索引」范围，属于对他人作品的转载/复制使用。上线前请务必阅读「内容边界与合规」。

---


## 目录结构

```
.
├── src/
│   ├── sources.py        # 源列表 + 分类关键词 + 来源权重（最常改）
│   ├── fetcher.py        # RSS 并发抓取 / 解析去重 / 评分 / 正文抓取 / 同题聚类
│   └── build.py          # 归档 JSON + 生成报纸式站点与文章页 + rss.xml
├── frontend/             # 纯 HTML + CSS + Vanilla JS，零框架
│   ├── index.html / archive.html / about.html
│   ├── article-template.html   # 详情页模板（{{占位符}} 由 build.py 替换，含手机底栏）
│   ├── css/style.css           # 报纸铅字排版 + 四档字体 + 手机底栏
│   └── js/shell.js / main.js / archive.js / article.js
│                              # 全站固定顶栏 / 头版 / 往期 / 详情页听报
├── content/data/         # Git 持久化的归档
│   ├── news.json / archive.json / health.json
│   ├── daily/YYYY-MM-DD.json       # B 档：轻量索引，无 paragraphs
│   └── fulltext/YYYY-MM-DD/<id>.json  # A 档：开放许可源正文（仅许可允许者）
├── .content-cache/       # C 档：其余源正文，7 天滚动窗口（actions/cache，已 gitignore）
├── dist/                 # 站点产物（CI 生成，已 gitignore）
│   ├── index.html / archive.html / about.html / rss.xml
│   ├── article/<id>.html      # 逐篇正文页（当期 + A/C 档存档）
│   └── data/
│       ├── reading.json          # 读报模式用的当期正文纯文本
│       └── fulltext-index.json   # 存档清单：哪些 article id 有本地正文页
└── .github/workflows/news.yml  # build + deploy 双 job
```

数据流：`SOURCES → RSS 并发抓取 → 去重/分类/评分 → 正文抓取（纯文本段落）→ 同题聚类（打 story_id / 选簇代表）→ 三档留存 → dist/ → deploy-pages`。

**默认正文不长期进 Git**：B 档索引只存标题、摘要、链接、分类等轻量字段；C 档正文放 `.content-cache/`，由 `actions/cache` 跨 run 传递，7 天窗口且**从不进提交历史**；只有 A 档（许可证明确允许全文转载的源）才把正文写进 `content/data/fulltext/`。这样既让往期能回读正文，又不把仓库撑爆、不把无授权正文永久留在历史里。详见「配置说明 → 三档留存」。

---


## 后续可扩展

- 加 `--site-url` 并在 `about.html` 放联系信息
- 用 LLM 生成「每日简报」段落（只做概括、不复制原文表达）
- 给同题簇加跨期追踪（同一事件在多期之间的延续）
- Cloudflare Workers 定时触发 + KV 做准实时同步

## 许可

代码 MIT；新闻内容版权归各原作者及原媒体所有，详见 `LICENSE` 与「内容边界与合规」。

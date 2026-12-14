# 全球中文新闻导读

基于 **GitHub Actions + GitHub Pages** 的自动新闻聚合静态站：定时抓取公开 RSS → 去重、来源分级、分类评分 → 生成 JSON 归档与静态页面 → 自动部署。零服务器、零数据库，公共仓库免费。

> 定位是**导读/索引站**：只展示原标题、极短摘要、原文链接与来源署名，不转载全文。请务必阅读下方「合规边界」。

---

## 一、5 步上线

1. **建仓库**：在 GitHub 新建**公开**仓库（例如 `chinese-news-aggregator`），把本目录所有文件推上去：
   ```bash
   git init && git add . && git commit -m "init: 全球中文新闻导读" && git push -u origin main
   ```
2. **开启 Pages**：仓库 `Settings → Pages → Build and deployment → Source` 选 **GitHub Actions**（不是「Deploy from a branch」）。自定义域名可在同一页绑定，HTTPS 自动签发。
3. **手动跑一次**：`Actions → 全球中文新闻聚合与部署 → Run workflow`。首次部署成功后访问 `https://<用户名>.github.io/<仓库名>/`。
4. **看健康报告**：打开 `https://<用户名>.github.io/<仓库名>/data/health.json`，或在 Actions 日志里看哪些源失败。
5. **按需调源**：编辑 `src/sources.py`，把失效源 `enabled: False`，补上你想加的中文源，提交即可。

> 公共仓库的标准 GitHub 托管 runner 免费；私有仓库 Free 版只有 2000 分钟/月，建议保持公开。

---

## 二、目录结构

```
.
├── src/
│   ├── sources.py       # 源列表 + 分类关键词 + 来源权重（最常改的文件）
│   ├── fetcher.py       # aiohttp 并发抓取 / feedparser 解析 / 去重 / 评分
│   └── build.py         # 归档 JSON + 生成 dist/ + 生成 rss.xml
├── frontend/            # 纯 HTML + CSS + Vanilla JS，零框架零构建
│   ├── index.html / archive.html / about.html
│   ├── css/style.css
│   └── js/main.js / archive.js
├── content/data/        # 归档数据（由 Actions 回推，Git 持久化）
│   ├── news.json        # 今日
│   ├── archive.json     # 日期索引
│   ├── health.json      # 每源存活状态
│   └── daily/YYYY-MM-DD.json
├── dist/                # 站点产物（CI 生成，已 gitignore）
└── .github/workflows/news.yml
```

数据流：`SOURCES → collect() → 去重(标题/URL 归一化) + 关键词分类 + 评分排序 → content/data/ → dist/data/ → deploy-pages`。

---

## 三、配置说明

| 想改什么 | 改哪里 |
|---|---|
| 增删新闻源、权重、地区 | `src/sources.py` 的 `SOURCES` |
| 分类关键词 | `src/sources.py` 的 `CATEGORIES` |
| 重要性高信号词 | `src/sources.py` 的 `IMPORTANCE_KEYWORDS` |
| 更新频率 | `.github/workflows/news.yml` 的 `cron`（**UTC**，避开整点） |
| 摘要长度 / 关闭摘要 | `build.py --summary-limit 120`；设为 `0` 则完全不生成摘要 |
| 入选门槛 | `build.py --min-score 6.0` |
| 归档保留 | `build.py --days 180` |
| 抓取并发 / 超时 | `build.py --concurrency 8 --timeout 15` |
| RSS 站点地址 | `build.py --site-url https://你的域名/` |

本地预览（无需网络，用演示数据）：
```bash
pip install -r requirements.txt
python src/build.py --demo
cd dist && python -m http.server 8080     # 浏览器打开 http://localhost:8080
```
本地真实抓一次：`python src/build.py --concurrency 4 --timeout 10`。

---

## 四、数据源维护（长期主要成本）

- 中文国际媒体这批 `feedx.net` 地址来自社区项目 [awesome-newsCN-feeds](https://github.com/RSS-Renaissance/awesome-newsCN-feeds) 的 OPML，属**第三方中转**，可能随时下线或改版。
- 标注「需自检」的公开 feed 请以 `health.json` 的 `status` 为准，长期 `failed` 或 `empty` 的源直接关掉。
- 没有官方 RSS 的站点，可用 [RSSHub](https://github.com/DIYgod/RSSHub) 生成路由；建议**自架实例**，公共实例有限流。示例写法已放在 `sources.py` 末尾。
- 每次构建只保留 `news.json` 当日 + `daily/` 分日归档，避免仓库无限膨胀。Pages 已发布站点上限 1GB、源仓库建议 ≤1GB、月带宽软限 100GB。
- 若某次抓取一条都没拿到（网络抖动或源集体 403），构建会**沿用上次归档数据**并标记 `stale: true`，页面顶部显示提示、当日不写伪归档，避免把站点清空；失败明细都记在 `health.json`。

---

## 五、合规边界（上线前必读）

1. 互联网媒体转载他人作品，依法须**经著作权人许可并支付报酬**，并指明作者姓名、作品名称及作品来源；只有「单纯事实消息」不受著作权法保护，包含独创性劳动的消息、通讯、特写、报道均不在此列。
2. 因此本站默认形态为：**原标题 + ≤120 字摘要（可关闭）+ 原文链接 + 醒目来源署名 + 发布时间**；不抓正文、不缓存原文图片、不改写标题、不做洗稿整合。新闻内容版权归原作者及原媒体所有，项目代码的 MIT 许可**不覆盖新闻内容**。
3. 《互联网新闻信息服务管理规定》要求转载遵守著作权法规、健全信息发布审核等制度；网信部门通报的典型违规中包含「发布国际时事信息未标注来源、无法溯源」。本项目已在每张卡片与 RSS `<source>` 中强制署名，请勿移除。
4. GitHub Pages 的使用限制明确不允许作为免费 Web 托管来运行在线业务、电商或商业 SaaS。本项目应保持**非商业、技术演示性质的聚合导读**，不挂广告变现、不做新闻采编服务。
5. 若权利方不希望被收录，提 issue 即可从 `SOURCES` 中移除。

---

## 六、已知限制

- `schedule` 最短每 5 分钟一次，按 UTC 在默认分支最新提交上触发；平台高负载时（尤其整点）**可能延迟甚至丢弃排队作业**，所以本站不承诺实时性。需要精确准点可用外部调度器调用 `workflow_dispatch` API 兜底。
- 公共仓库若 **60 天无仓库活动**，计划工作流会被自动禁用；偶尔手动 `Run workflow` 一次即可。
- 纯静态站点：没有全文检索后端、用户系统、评论与后台审核。要这些能力需换 SSR + 数据库方案。
- 内容自动采集、未经人工逐条核实，可能存在延迟、遗漏、错标；重大信息请回看原文交叉验证。

---

## 七、后续可扩展

- 加 `--site-url` 并在 `about.html` 里放备案/联系信息（如面向国内公开服务，需另行评估资质要求）
- 用 LLM 生成「每日简报」段落，但只在**不复制原文表达**的前提下做概括
- Cloudflare Workers 定时触发 + KV 做准实时与收藏同步
- 按 `region` 增加「全球视角」地图式筛选

## 许可

代码 MIT；新闻内容版权归各原作者及原媒体所有，详见 `LICENSE` 与「合规边界」。

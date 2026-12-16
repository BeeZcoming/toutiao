"""
异步抓取 + 解析 + 去重 + 分类评分。

合规约定：只保留原标题、极短摘要、原文链接、来源署名与发布时间，
不抓取正文、不缓存原文图片、不改写标题。摘要长度由 build.py 的 --summary-limit 控制，
设为 0 可完全关闭摘要（最保守形态）。
"""
from __future__ import annotations

import asyncio
import hashlib
import re
import time
import unicodedata
from datetime import datetime, timezone
from collections import Counter
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

import aiohttp
import feedparser
from bs4 import BeautifulSoup

from sources import SOURCES, CATEGORIES, CATEGORY_PRIORITY, IMPORTANCE_KEYWORDS

# 兼容部分站点对非浏览器 UA 的拦截，同时保留 bot 标识便于对方识别
UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/122.0.0.0 Safari/537.36 ChineseNewsAggregator/1.0")
TRACK_PARAMS = {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "spm", "from", "ref", "share_token"}


def _norm_title(title: str) -> str:
    t = unicodedata.normalize("NFKC", title or "").lower()
    return re.sub(r"[\s\W_]+", "", t)


def _norm_url(url: str) -> str:
    try:
        p = urlsplit(url or "")
        q = [(k, v) for k, v in parse_qsl(p.query) if k.lower() not in TRACK_PARAMS]
        return urlunsplit((p.scheme, p.netloc.lower(), p.path.rstrip("/"), urlencode(q), ""))
    except Exception:
        return (url or "").split("#")[0]


def _clean_text(html: str, limit: int) -> str:
    if limit <= 0 or not html:
        return ""
    txt = BeautifulSoup(html, "html.parser").get_text(" ", strip=True)
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt[:limit] + ("…" if len(txt) > limit else "")


def _entry_time(entry: dict):
    for key in ("published_parsed", "updated_parsed", "created_parsed"):
        t = entry.get(key)
        if t:
            try:
                return datetime(*t[:6], tzinfo=timezone.utc), False
            except Exception:
                pass
    return None, True


def classify(title: str, summary: str = "") -> str:
    text = f"{title} {summary[:80]}"
    best, best_hit = "其他", 0
    for cat in CATEGORY_PRIORITY:
        hit = sum(1 for kw in CATEGORIES[cat] if kw.lower() in text.lower())
        if hit > best_hit:
            best, best_hit = cat, hit
    return best


def score_item(title: str, src: dict, ts: datetime, now: datetime) -> int:
    hits = sum(1 for kw in IMPORTANCE_KEYWORDS if kw.strip().lower() in title.lower())
    age_h = max(0.0, (now - ts).total_seconds() / 3600)
    recency = max(0.0, 6.0 - age_h / 12.0)  # 3 天内线性衰减
    return round(src["weight"] * 2 + hits * 2 + recency, 1)


IMAGE_EXT = (".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif")


def _looks_like_image(url: str) -> bool:
    """粗判图片地址：只看 URL 形态，不发起请求、不下载文件。"""
    u = (url or "").strip()
    if not u.startswith("https://"):   # 只收 HTTPS，避免 Pages 混合内容被拦
        return False
    low = u.lower()
    return any(ext in low for ext in IMAGE_EXT) or "/image/" in low or "image" in low.split("?")[0][-24:]


def feed_image(entry: dict, summary_html: str = "") -> str:
    """从 RSS 自带字段提取配图 URL。只记录地址，不下载、不缓存图片文件。"""
    cands: list[str] = []
    for key in ("media_content", "media_thumbnail"):
        for m in entry.get(key) or []:
            if isinstance(m, dict) and m.get("url"):
                cands.append(m["url"])
    for lk in entry.get("links") or []:
        if isinstance(lk, dict) and (lk.get("rel") == "enclosure" or "image" in (lk.get("type") or "")):
            if lk.get("href"):
                cands.append(lk["href"])
    enc = entry.get("enclosure")
    if isinstance(enc, dict) and enc.get("href"):
        cands.append(enc["href"])
    if summary_html:
        try:
            img = BeautifulSoup(summary_html, "html.parser").find("img")
            if img and img.get("src"):
                cands.append(img["src"])
        except Exception:
            pass
    for c in cands:
        if _looks_like_image(c):
            return c.strip()
    return ""


def article_image(body: bytes) -> str:
    """从文章页 og:image / twitter:image 补一张配图地址，复用已抓的正文响应。"""
    try:
        soup = BeautifulSoup(body, "html.parser")
    except Exception:
        return ""
    cands = []
    for m in soup.select('meta[property="og:image"], meta[property="og:image:url"], '
                        'meta[name="twitter:image"], meta[name="twitter:image:src"]'):
        if m.get("content"):
            cands.append(m["content"])
    for c in cands:
        if _looks_like_image(c):
            return c.strip()
    return ""


def parse_feed(body: bytes, src: dict, now: datetime, summary_limit: int, max_per_source: int) -> list[dict]:
    feed = feedparser.parse(body)
    out: list[dict] = []
    for e in feed.entries[:max_per_source]:
        title = (e.get("title") or "").strip()
        link = (e.get("link") or "").strip()
        if not title or not link.startswith("http"):
            continue
        ts, estimated = _entry_time(e)
        if ts is None:
            ts, estimated = now, True
        raw_summary = e.get("summary") or e.get("description") or ""
        summary = _clean_text(raw_summary, summary_limit)
        out.append({
            "title": title,
            "link": link,
            "image": feed_image(e, raw_summary),
            "summary": summary,
            "source": src["name"],
            "group": src["group"],
            "region": src["region"],
            "published": ts.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
            "time_estimated": estimated,
            "category": classify(title, summary),
            "score": score_item(title, src, ts, now),
            "content_allowed": src.get("content", True),
            "feed_origin": src.get("feed_origin", "unknown"),
            "license": src.get("license", ""),
            "archive_full": bool(src.get("archive_full", False)),
            "_title_key": _norm_title(title),
            "_url_key": _norm_url(link),
        })
    return out


async def _fetch_one(session: aiohttp.ClientSession, src: dict, sem: asyncio.Semaphore,
                     now: datetime, timeout: int, summary_limit: int, max_per_source: int) -> tuple[list[dict], dict]:
    t0 = time.monotonic()
    health = {"name": src["name"], "group": src["group"], "url": src["url"], "status": "ok", "count": 0, "error": "", "ms": 0}
    try:
        async with sem:
            async with session.get(src["url"], timeout=aiohttp.ClientTimeout(total=timeout)) as resp:
                resp.raise_for_status()
                body = await resp.read()
        items = parse_feed(body, src, now, summary_limit, max_per_source)
        health["count"] = len(items)
        if not items:
            health["status"] = "empty"
            health["error"] = "解析到 0 条有效条目"
        return items, health
    except Exception as exc:  # 单源失败不能拖垮整站
        health["status"] = "failed"
        health["error"] = f"{type(exc).__name__}: {str(exc)[:160]}"
        return [], health
    finally:
        health["ms"] = int((time.monotonic() - t0) * 1000)


# —— 原文正文抓取 ——
# 只取纯文本段落：不复制源站 HTML/样式/图片，不改写文字。
CONTENT_SELECTORS = [
    "article", "main", "[itemprop='articleBody']", ".article-content", ".post-content",
    ".story-body", ".article-body", ".entry-content", "#article-body", "#content", ".content",
]
DROP_TAGS = ["script", "style", "nav", "header", "footer", "aside", "form", "iframe",
             "noscript", "svg", "button", "select", "figure", "figcaption"]

# 段落级噪声：源站把 APP 推广、订阅引导、备案号直接写进 <article> 内的 <p>，
# 外层 footer 被 DROP_TAGS 删掉也拦不住。这些不是新闻内容、也不是权利信息，
# 属于站点外壳，只做展示层剔除，不回写归档与 A 档存档。
NOISE_PATTERNS = [
    r"(下载|下載).{0,16}(APP|应用|應用程式|一手新聞)",
    r"(订阅|訂閱).{0,10}(新闻信|新聞信|电子报|電子報)",
    r"(新闻信|新聞信|每日新聞信|电邮新闻|電郵新聞)",
    r"(贊助|赞助).{0,20}(新聞自由|新闻自由|力量|守護|守护)",
    r"選擇與事實站在一起|选择与事实站在一起",
    r"(ICP备|ICP備|公网安备|公網安備)",
    r"(增值电信业务经营许可证|互聯網新聞信息服務許可證|互联网新闻信息服务许可证)",
    r"^Android版$|^iOS版$",
]
NOISE_RE = re.compile("|".join(NOISE_PATTERNS), re.I)

# 权利管理信息：版权声明、授权范围。必须保留且标注，绝不删除。
# 依央视国际网络版权声明第十二条「应保护作品权利信息，不得修改、删除作品的权利信息」，
# 也是 README「正文前后重复署名与版权声明」约束的落地点。
# 判定要严：新闻正文里「来源：」「版权归属问题」很常见，不能因为出现一个词
# 就把正文段降成小字、还从朗读队列里剔掉。只认明确的授权/版权措辞。
CREDIT_PATTERNS = [
    r"^\s*[©Ⓒ]|\(c\)\s*20\d{2}|copyright|版权声明|版權聲明|著作权法保护|著作權法保護",
    r"不得转载|不得轉載|非經授權|未经授权|不得擅自使用|不得公開播送|不得公开播送",
    r"不得公開傳輸|不得公开传输|保留所有权利|保留所有權利|all rights reserved",
    r"受到刑事追究|导致追偿|導致追償|书面授权|書面授權|版权所有|版權所有",
]
CREDIT_RE = re.compile("|".join(CREDIT_PATTERNS), re.I)

# 只在正文末尾这个窗口里剔除站点外壳。用户贴的推广/备案号全在文末，
# 新闻正文中间的「下载 App」「取得许可证」是内容，不是外壳。
TAIL_WINDOW = 16


def is_noise(text: str) -> bool:
    """是否站点外壳（推广/订阅/备案号），只在文末窗口调用。

    只判短段落；长段落一律放行，宁可漏掉一条尾巴，也不能删掉一句新闻。
    """
    t = (text or "").strip()
    return 0 < len(t) <= 80 and bool(NOISE_RE.search(t))


def is_credit(text: str) -> bool:
    """是否权利管理信息；保留原文，只在渲染时弱化样式、朗读时跳过。

    限定短段（≤150 字），避免长新闻段里带一句「未经授权」就被整体降级。
    """
    t = (text or "").strip()
    return 0 < len(t) <= 150 and bool(CREDIT_RE.search(t))


def strip_tail_noise(paras: list[str], *, enabled: bool) -> list[str]:
    """只剔除文末窗口内的站点外壳，正文主体一个字不动。

    短文章尤其要小心：若只按「末尾 10 段」算，一篇 9 段的文章会整篇落入窗口，
    正文里的「下载 App」「取得许可证」等新闻段会被当成外壳删掉——那才是
    「正文没有了」的真正来源。所以再叠一道保护：前半段永不参与判定。
    """
    if not enabled or not paras:
        return paras
    start = max(len(paras) // 2, len(paras) - TAIL_WINDOW)
    return [t for i, t in enumerate(paras)
            if i < start or not is_noise(t) or is_credit(t)]


def parse_article_html(body: bytes, max_chars: int, *, filter_noise: bool = True) -> list[str]:
    """从文章页提取正文纯文本段落。源站改版时返回空列表，由文章页降级提示。

    filter_noise=False 用于 A 档开放许可源：其许可多要求「整篇刊出、不作任何编辑」，
    此时一个字符都不动。
    """
    soup = BeautifulSoup(body, "html.parser")
    for tag in soup(DROP_TAGS):
        tag.decompose()
    root = None
    for sel in CONTENT_SELECTORS:
        node = soup.select_one(sel)
        if node and len(node.get_text(strip=True)) > 80:
            root = node
            break
    if root is None:
        root = soup.body or soup

    paras: list[str] = []
    for p in root.find_all(["p", "h2", "h3"]):
        t = re.sub(r"\s+", " ", p.get_text(" ", strip=True)).strip()
        if len(t) < 8 or t in paras:
            continue
        paras.append(t)
        if sum(len(x) for x in paras) >= max_chars:
            break
    if len(paras) < 2:
        raw = root.get_text("\n", strip=True)
        paras = [re.sub(r"\s+", " ", x).strip() for x in raw.split("\n")
                 if len(x.strip()) >= 12][:60]
    paras = strip_tail_noise(paras, enabled=filter_noise)
    out, total = [], 0
    for t in paras:
        if total + len(t) > max_chars:
            out.append(t[:max(0, max_chars - total)] + "…（正文已截断，请见原文）")
            break
        out.append(t)
        total += len(t)
    return out


async def enrich_content(session: aiohttp.ClientSession, items: list[dict], *,
                         limit: int, concurrency: int, timeout: int,
                         max_chars: int, with_images: bool = True) -> dict:
    """并发抓取正文，写回 item['paragraphs'] 与 item['content_ok']。单篇失败不影响其他条目。

    content_allowed=False 的条目（sources.py 里 content: False）跳过正文抓取，
    只保留标题/摘要/链接/署名；它们仍参与归档与版面编排，不会被删掉。
    """
    # 全部条目先初始化，保证被跳过的条目也有完整字段，下游不用到处 .get 兜底
    for it in items:
        it.setdefault("paragraphs", [])
        it.setdefault("content_ok", False)
    allowed = [it for it in items if it.get("content_allowed", True)]
    skipped = len(items) - len(allowed)
    targets = allowed[:limit] if limit > 0 else allowed
    sem = asyncio.Semaphore(concurrency)
    stats = {"requested": len(targets), "ok": 0, "failed": 0,
             "skipped": skipped, "images": 0}

    async def one(it: dict):
        try:
            async with sem:
                async with session.get(it["link"], timeout=aiohttp.ClientTimeout(total=timeout)) as resp:
                    resp.raise_for_status()
                    body = await resp.read()
            if with_images and not it.get("image"):
                it["image"] = article_image(body)
            # A 档开放许可源原样保留（许可常要求整篇、不编辑）；其余源做展示层净化
            paras = parse_article_html(body, max_chars,
                                       filter_noise=not it.get("archive_full"))
            if paras:
                it["paragraphs"] = paras
                it["content_ok"] = True
                stats["ok"] += 1
            else:
                stats["failed"] += 1
        except Exception:
            stats["failed"] += 1

    await asyncio.gather(*[one(it) for it in targets])
    return stats


# —— 同题聚类 ——
# 多源报道同一事件时，标题不同、URL 不同、来源不同，URL/标题归一化去重看不出来。
# 这里只做「分组与排序」，一个字都不改、不删稿、不合并改写，避免滑向洗稿/衍生再造。
STORY_WINDOW_HOURS = 12      # 同一事件的不同报道通常集中在数小时内
STORY_THRESHOLD = 0.85       # IDF 加权共享分门槛，宁可少聚、不可误杀独立报道
STORY_STOP = {
    "报道", "消息", "最新", "相关", "表示", "指出", "认为", "举行", "进行", "发布",
    "公布", "记者", "新闻", "今日", "今天", "目前", "已经", "将于", "一项", "一个",
    "中国", "美国", "国际", "全球", "世界", "国家", "政府", "总统", "总理", "方面",
}

def _story_features(title: str):
    """中文 2-gram + 英数整词；数值实体单独留存作强信号。"""
    t = unicodedata.normalize("NFKC", title or "").lower()
    chunks = re.findall(r"[\u4e00-\u9fff]+|[a-z0-9]+", t)
    toks, nums = set(), set()
    for c in chunks:
        if re.fullmatch(r"[a-z0-9]+", c):
            if re.search(r"\d", c) and len(c) <= 12:
                nums.add(c)
            if len(c) >= 2:
                toks.add("w:" + c)
        else:
            for i in range(len(c) - 1):
                g = c[i:i + 2]
                if g not in STORY_STOP:
                    toks.add("c:" + g)
            if len(c) == 1:
                toks.add("c:" + c)
    return toks, nums


def _story_time(it: dict) -> datetime:
    try:
        return datetime.fromisoformat(it["published"].replace("Z", "+00:00"))
    except Exception:
        return datetime.now(timezone.utc)


def _story_sim(fa, fb, df: dict, n: int) -> float:
    """IDF 加权共享分：稀有专有词（原油/会宁/稀土）给高分，套话与跨期主题词趋近 0。

    不用比例型相似度——中文标题长、bigram 集合大，Jaccard/overlap 会被大量
    无区分度字符稀释，同一事件的两条报道反而算不出相似。
    """
    ta, na = fa[0], fa[1]
    tb, nb = fb[0], fb[1]
    inter = ta & tb
    if len(inter) < 2:       # 只共享一个词面特征（如「峰会」）不算同题
        return 0.0
    cutoff = max(2, 0.3 * n)          # 出现面超过三成的主题词（如 g20）不计分
    score = sum(1 / (df[t] ** 1.5) for t in inter if df[t] <= cutoff)
    # 纯数字实体（伤亡数、金额、届次）是强信号；g20 / ai 这类含字母的不算
    pure = {x for x in (na & nb) if x.isdigit()}
    return score + (0.10 if pure else 0.0)


def cluster_stories(items: list[dict], *, window_hours: float = STORY_WINDOW_HOURS,
                    threshold: float = STORY_THRESHOLD) -> dict:
    """给每条写 story_id / is_primary / story_size，返回可观测指标。

    只在簇内挑展示代表（优先有全文、再按重要度），不改全局 score 与排序。
    """
    n = len(items)
    if not n:
        return {"items": 0, "stories": 0, "dup_ratio": 0.0, "largest": 0,
                "clustered_items": 0, "clusters": 0, "window_hours": window_hours}
    feats = [_story_features(it.get("title", "")) for it in items]
    times = [_story_time(it) for it in items]
    df = {}
    for toks, _ in feats:
        for t in toks:
            df[t] = df.get(t, 0) + 1
    parent = list(range(n))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)

    for i in range(n):
        for j in range(i + 1, n):
            if abs((times[i] - times[j]).total_seconds()) > window_hours * 3600:
                continue
            if _story_sim(feats[i], feats[j], df, n) >= threshold:
                union(i, j)

    groups: dict[int, list[int]] = {}
    for i in range(n):
        groups.setdefault(find(i), []).append(i)

    for idxs in groups.values():
        # 代表：有正文 > 重要度 > 时间新；仅在簇内决定谁折叠谁
        primary = max(idxs, key=lambda k: (
            bool(items[k].get("paragraphs")),
            items[k].get("score", 0),
            items[k].get("published", ""),
        ))
        sid = hashlib.sha1(items[primary]["link"].encode("utf-8")).hexdigest()[:10]
        for k in idxs:
            items[k]["story_id"] = sid
            items[k]["is_primary"] = (k == primary)
            items[k]["story_size"] = len(idxs)

    sizes = [len(v) for v in groups.values()]
    clustered = sum(s for s in sizes if s > 1)
    return {
        "items": n, "stories": len(groups),
        "dup_ratio": round(1 - len(groups) / n, 3),
        "largest": max(sizes),
        "clustered_items": clustered,
        "clusters": sum(1 for s in sizes if s > 1),
        "window_hours": window_hours,
    }


async def collect(now: datetime, *, concurrency: int = 8, timeout: int = 15,
                  summary_limit: int = 120, max_per_source: int = 30,
                  min_score: float = 6.0, fetch_content: bool = True,
                  content_limit: int = 300, content_concurrency: int = 6,
                  content_timeout: int = 12, content_max_chars: int = 12000,
                  with_images: bool = True) -> tuple[list[dict], dict, dict]:
    enabled = [s for s in SOURCES if s.get("enabled", True)]
    sem = asyncio.Semaphore(concurrency)
    headers = {"User-Agent": UA, "Accept": "application/rss+xml, application/xml, text/xml, */*"}
    def dedupe(results) -> list[dict]:
        seen_titles: set[str] = set()
        seen_urls: set[str] = set()
        out: list[dict] = []
        for batch, _ in results:
            for it in batch:
                if it["_title_key"] and (it["_title_key"] in seen_titles or it["_url_key"] in seen_urls):
                    continue
                seen_titles.add(it["_title_key"])
                seen_urls.add(it["_url_key"])
                if it["score"] < min_score:
                    continue
                it.pop("_title_key")
                it.pop("_url_key")
                out.append(it)
        out.sort(key=lambda x: (x["score"], x["published"]), reverse=True)
        return out

    async with aiohttp.ClientSession(headers=headers) as session:
        results = await asyncio.gather(*[
            _fetch_one(session, s, sem, now, timeout, summary_limit, max_per_source) for s in enabled
        ])
        items = dedupe(results)
        content_stats = (await enrich_content(
            session, items, limit=content_limit, concurrency=content_concurrency,
            timeout=content_timeout, max_chars=content_max_chars, with_images=with_images,
        )) if fetch_content and items else {"requested": 0, "ok": 0, "failed": 0,
                                            "skipped": len(items) if not fetch_content else 0, "images": 0}
        if not with_images:
            for it in items:
                it["image"] = ""
        content_stats["images"] = sum(1 for it in items if it.get("image"))
        content_stats["image_mode"] = "hotlink" if with_images else "off"

    health_list = [h for _, h in results]
    health = {
        "total_sources": len(enabled),
        "ok": sum(1 for h in health_list if h["status"] == "ok"),
        "empty": sum(1 for h in health_list if h["status"] == "empty"),
        "failed": sum(1 for h in health_list if h["status"] == "failed"),
        "origins": dict(Counter(s.get("feed_origin", "unknown") for s in enabled)),
        "sources": sorted(health_list, key=lambda h: (h["status"] != "failed", h["name"])),
    }
    return items, health, content_stats

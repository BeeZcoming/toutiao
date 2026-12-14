"""
异步抓取 + 解析 + 去重 + 分类评分。

合规约定：只保留原标题、极短摘要、原文链接、来源署名与发布时间，
不抓取正文、不缓存原文图片、不改写标题。摘要长度由 build.py 的 --summary-limit 控制，
设为 0 可完全关闭摘要（最保守形态）。
"""
from __future__ import annotations

import asyncio
import re
import time
import unicodedata
from datetime import datetime, timezone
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


def parse_article_html(body: bytes, max_chars: int) -> list[str]:
    """从文章页提取正文纯文本段落。源站改版时返回空列表，由文章页降级提示。"""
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
    """并发抓取正文，写回 item['paragraphs'] 与 item['content_ok']。单篇失败不影响其他条目。"""
    targets = items[:limit] if limit > 0 else items
    sem = asyncio.Semaphore(concurrency)
    stats = {"requested": len(targets), "ok": 0, "failed": 0, "images": 0}

    async def one(it: dict):
        it.setdefault("paragraphs", [])
        it["content_ok"] = False
        try:
            async with sem:
                async with session.get(it["link"], timeout=aiohttp.ClientTimeout(total=timeout)) as resp:
                    resp.raise_for_status()
                    body = await resp.read()
            if with_images and not it.get("image"):
                it["image"] = article_image(body)
            paras = parse_article_html(body, max_chars)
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
        )) if fetch_content and items else {"requested": 0, "ok": 0, "failed": 0, "images": 0}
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
        "sources": sorted(health_list, key=lambda h: (h["status"] != "failed", h["name"])),
    }
    return items, health, content_stats

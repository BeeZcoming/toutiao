"""
构建入口：抓取 RSS -> 抓取原文正文 -> 分档归档 -> 生成报纸式静态站点 dist/ -> 生成 rss.xml。

三档留存（按「有没有授权」划，不按「想留多久」划）：
  A 开放许可源  : 正文写进 content/data/fulltext/，随 Git 长期存档（--fulltext-days）
  B 全部源      : 轻量索引 content/data/daily/，无 paragraphs（--days，默认 180）
  C 其余源正文  : 只进 .content-cache/（由 actions/cache 跨 run 恢复），7 天窗口，不进 Git
用法：
    python src/build.py                    # 正常抓取（CI 用这个）
    python src/build.py --demo             # 演示样张，本地无网络也能预览
    python src/build.py --no-content       # 只抓 RSS，不抓正文（退回索引站形态）
    python src/build.py --content-limit 0  # 不限制抓正文的篇数
    python src/build.py --days 90          # 轻量索引保留 90 天
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import html
import json
import shutil
import sys
import urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

from fetcher import collect, cluster_stories  # noqa: E402
from sources import validate_sources  # noqa: E402

SHANGHAI = timezone(timedelta(hours=8))
DATA_DIR = ROOT / "content" / "data"
DAILY_DIR = DATA_DIR / "daily"
FULLTEXT_DIR = DATA_DIR / "fulltext"          # A 档：开放许可源正文，进 Git
CACHE_DIR = ROOT / ".content-cache"           # C 档：其余源正文，只进 Actions cache
CACHE_FILE = CACHE_DIR / "bundle.json"
FRONTEND = ROOT / "frontend"
TEMPLATE = FRONTEND / "article-template.html"
DIST = ROOT / "dist"

# 开放许可源里也可能混有「本社转载稿 / 更严格许可」的逐篇例外，
# 命中这些标记时退回 C 档，不擅自长期存档。
RESTRICTED_MARKERS = ("CC BY-NC-ND", "CC BY-ND", "不得演绎", "禁止演绎", "ALL RIGHTS RESERVED")


def iso_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")


def copy_tree(src: Path, dst: Path) -> None:
    """只做 mkdir + copyfile，不复制权限/时间戳等元数据（兼容受限文件系统）。"""
    dst.mkdir(parents=True, exist_ok=True)
    for p in sorted(src.rglob("*")):
        target = dst / p.relative_to(src)
        if p.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, target)


def prune_archive(days: int) -> None:
    if not DAILY_DIR.exists():
        return
    cutoff = (datetime.now(SHANGHAI) - timedelta(days=days)).date().isoformat()
    for f in DAILY_DIR.glob("*.json"):
        if f.stem < cutoff:
            f.unlink()


def prune_fulltext(days: int) -> None:
    """A 档按自身窗口清理；目录名就是日期。"""
    if not FULLTEXT_DIR.exists():
        return
    cutoff = (datetime.now(SHANGHAI) - timedelta(days=days)).date().isoformat()
    for d in FULLTEXT_DIR.iterdir():
        if d.is_dir() and d.name < cutoff:
            shutil.rmtree(d)


def archive_eligible(it: dict) -> bool:
    """是否属于 A 档：有许可、显式开启、抓到正文、且无更严格许可标记。"""
    if not it.get("archive_full") or not it.get("license"):
        return False
    if not it.get("paragraphs"):
        return False
    blob = (it.get("summary", "") + " " + " ".join(it["paragraphs"][:3])).upper()
    return not any(m in blob for m in RESTRICTED_MARKERS)


def load_cache() -> dict[str, dict]:
    try:
        obj = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
        if isinstance(obj.get("items"), dict):
            return obj["items"]
    except Exception:
        pass
    return {}


def prune_cache(items: dict[str, dict], days: int) -> dict[str, dict]:
    cutoff = (datetime.now(SHANGHAI) - timedelta(days=days)).date().isoformat()
    return {k: v for k, v in items.items() if v.get("date", "") >= cutoff}


def archive_record(it: dict, date: str, tier: str) -> dict:
    """存档条目的统一结构：正文 + 渲染文章页所需的最小元信息。"""
    keys = ("title", "link", "source", "category", "region", "published", "score",
            "summary", "image", "paragraphs", "story_id", "is_primary", "story_size",
            "content_allowed", "license")
    out = {k: it.get(k, "" if k in ("summary", "image", "license") else None) for k in keys}
    out.update({"date": date, "tier": tier,
                "article": it.get("article", f"article/{article_id(it['link'])}.html"),
                "excerpt": any("正文已截断" in p for p in it.get("paragraphs", []))})
    return out


def article_id(link: str) -> str:
    return hashlib.sha1(link.encode("utf-8")).hexdigest()[:12]


def image_block(url: str, source: str, cls: str = "news-figure") -> str:
    """只输出原图热链，不下载、不缓存、不改写；失败时由 onerror 隐藏整块。"""
    if not url:
        return ""
    e = html.escape
    return (f'<figure class="{e(cls)}">'
            f'<img src="{e(url)}" alt="原文配图" loading="lazy" decoding="async" '
            f'referrerpolicy="no-referrer" '
            f'onerror="this.closest(\'figure\').style.display=\'none\'">'
            f'<figcaption>图片来源：{e(source)} · 版权归原媒体所有，本站不缓存图片</figcaption>'
            f'</figure>')


def nav_block(url: str, title: str, side: str) -> str:
    """文章末尾的翻篇块；边界处给可回头的落点，不留死链接。"""
    e = html.escape
    label = "← 上一篇" if side == "prev" else "下一篇 →"
    short = (title or "").strip()
    if len(short) > 42:
        short = short[:42] + "…"
    if url:
        return (f'<a class="anav {side}" href="{e(url)}">'
                f'<span class="anav-kicker">{label}</span><strong>{e(short)}</strong></a>')
    if side == "prev":
        return ('<a class="anav prev" href="../index.html">'
                '<span class="anav-kicker">← 已是本期第一篇</span><strong>返回头版</strong></a>')
    return ('<span class="anav next disabled">'
            '<span class="anav-kicker">← 已是本期最后一篇</span><strong>读完本期，回看往期</strong></span>')


def story_block(it: dict, peers: list[dict]) -> str:
    """文章页「同题报道」：只列标题、来源与原文链接，不复制任何正文表达。"""
    others = [p for p in peers if p["link"] != it["link"]]
    if not others:
        return ""
    e = html.escape
    rows = "".join(
        f'<li><a href="{e("./" + Path(p["article"]).name)}">{e(p["title"])}</a>'
        f'<span class="peer-source">{e(p["source"])}</span>'
        f'<a class="peer-origin" href="{e(p["link"])}" rel="noopener">原文 ↗</a></li>'
        for p in others)
    return (f'<aside class="story-peers"><div class="story-peers-head">'
            f'同题报道 · 另有 {len(others)} 家</div><ul>{rows}</ul>'
            f'<p class="story-peers-note">仅列标题、来源与原文链接，各篇观点与表述请以原文为准。</p>'
            f'</aside>')


def render_article(it: dict, template: str, *, pos: int = 1, total: int = 1,
                   prev_url: str = "", next_url: str = "",
                   prev_title: str = "", next_title: str = "",
                   next_story_url: str = "", peers: list[dict] | None = None,
                   archive_note: str = "") -> str:
    e = html.escape
    if it.get("paragraphs"):
        body = '<div class="article-body">' + "".join(
            f"<p>{e(p)}</p>" for p in it["paragraphs"]) + "</div>"
    elif it.get("content_allowed") is False:
        # 主动按源配置不抓正文，和「抓取失败」是两回事，提示语不能混用
        body = ('<div class="no-content index-only">本源按配置只提供索引：'
                '标题、来源署名与原文链接。请点击上方「原文出处」前往源站阅读全文，'
                '本站不转载该源正文。</div>')
    else:
        body = ('<div class="no-content">本篇正文未能获取（源站反爬、改版或需登录），'
                '请点击上方原文链接阅读。本站不缓存原文图片、不改写原文。</div>')
    d = it.get("published") or iso_now()
    try:
        date = datetime.fromisoformat(d.replace("Z", "+00:00")).astimezone(SHANGHAI).strftime("%Y年%-m月%-d日")
    except Exception:
        date = d[:10]
    repl = {
        "TITLE": e(it["title"]), "SOURCE": e(it["source"]), "DATE": e(date),
        "CATEGORY": e(it.get("category", "")), "REGION": e(it.get("region", "")),
        "SCORE": e(str(it.get("score", ""))), "ORIGINAL_URL": e(it["link"]),
        "IMAGE_BLOCK": image_block(it.get("image", ""), it["source"]),
        "POS": str(pos), "TOTAL": str(total),
        "PREV_URL": e(prev_url), "NEXT_URL": e(next_url),
        "PREV_BLOCK": nav_block(prev_url, prev_title, "prev"),
        "NEXT_BLOCK": nav_block(next_url, next_title, "next"),
        "NEXT_STORY_URL": e(next_story_url),
        "STORY_BLOCK": story_block(it, peers or []),
        "BODY": body,
        "ARCHIVE_NOTE": f'<div class="archive-note">{e(archive_note)}</div>' if archive_note else "",
    }
    out = template
    for k, v in repl.items():
        out = out.replace("{{" + k + "}}", v)
    return out


def build_rss(items: list[dict], title: str, site_url: str) -> str:
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0"><channel>',
        f"<title>{escape(title)}</title>",
        f"<link>{escape(site_url)}</link>",
        "<description>全球中文新闻报纸式聚合刊：标题、摘要、原文链接与来源署名；正文版权归原作者及原媒体所有</description>",
        "<language>zh-CN</language>",
        f"<lastBuildDate>{escape(iso_now())}</lastBuildDate>",
    ]
    for it in items[:100]:
        lines += [
            "<item>",
            f"<title>{escape(it['title'])}</title>",
            f"<link>{escape(it['link'])}</link>",
            f"<guid isPermaLink=\"false\">{escape(it['link'])}</guid>",
            f"<pubDate>{escape(it['published'])}</pubDate>",
            f"<category>{escape(it['category'])}</category>",
            f"<source url=\"{escape(it['link'])}\">{escape(it['source'])}</source>",
            f"<description>{escape(it.get('summary', ''))}（来源：{escape(it['source'])}，全文请见原文链接）</description>",
            "</item>",
        ]
    lines.append("</channel></rss>")
    return "\n".join(lines)


def demo_items(now: datetime) -> list[dict]:
    """仅用于本地预览与冒烟测试的演示条目，不代表真实新闻。"""
    raw = [
        ("多国领导人就区域合作议题举行会谈并发布联合声明", "国际", "联合早报", "中文国际", "新加坡", 16.0),
        ("央行宣布下调基准利率，市场关注后续汇率走势", "财经", "FT中文网", "中文国际", "英国", 15.0),
        # 与上一条同题、不同来源：用于预览「按事件折叠」与「另有 1 家报道」角标
        ("央行降息落地，市场聚焦汇率后续走势", "财经", "路透中文网", "中文国际", "英国", 14.8),
        ("研究团队发布新一代开源大模型，推理成本显著下降", "科技", "量子位", "财经科技", "中国大陆", 14.0),
        ("联合国机构发布年度全球经济展望报告", "国际", "BBC News 中文", "中文国际", "英国", 13.0),
        ("多地迎来强降雨天气，气象部门发布预警通报", "社会", "澎湃新闻", "中国大陆", "中国大陆", 12.0),
        ("半导体厂商公布最新季度财报，营收创历史新高", "财经", "日经中文网", "中文国际", "日本", 11.5),
        ("天文学家公布新一轮深空观测结果", "科学", "果壳", "科学科普", "中国大陆", 10.0),
        ("亚洲区预选赛结束，两队获得晋级资格", "体育", "共同网", "中文国际", "日本", 9.0),
    ]
    # 演示配图用内嵌 SVG（不联网、不引用第三方图片）；正式运行时 image 是原图 HTTPS 地址
    demo_img = ("data:image/svg+xml;charset=utf-8," + urllib.parse.quote(
        '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">'
        '<rect width="640" height="360" fill="#ded6c2"/>'
        '<rect x="24" y="24" width="592" height="312" fill="none" stroke="#8e2318" stroke-width="3"/>'
        '<text x="320" y="175" text-anchor="middle" font-size="30" fill="#4a473f" '
        'font-family="serif">寰宇中文报 · 演示配图</text>'
        '<text x="320" y="215" text-anchor="middle" font-size="16" fill="#7a7466" '
        'font-family="serif">正式运行时显示原文配图（热链，不缓存）</text></svg>', safe=""))
    out = []
    for i, (title, cat, src, group, region, score) in enumerate(raw):
        out.append({
            "title": title,
            "link": "https://example.com/demo-article-" + str(i + 1),
            "image": demo_img,
            "summary": "这是演示摘要，仅用于预览报纸排版效果；正式运行时摘要来自源站的简短描述字段。",
            "source": src, "group": group, "region": region,
            "published": (now - timedelta(hours=i * 2)).isoformat().replace("+00:00", "Z"),
            "time_estimated": False, "category": cat, "score": score, "demo": True,
            "paragraphs": [
                f"演示正文：本段用于检验报纸式文章页的排版效果，对应条目「{title}」。正式运行时，这里的文字来自原文页面的纯文本段落，本站不改写、不缓存图片。",
                "第二段演示文字。正文按段落缩进排版，首段带首字下沉，右侧与底部均保留原始出处、来源署名与原文链接，便于读者回到源站核对。",
                "若某篇正文抓取失败，文章页会显示明确的降级提示并引导点击原文链接，而不会用摘要冒充正文。",
            ],
            "content_ok": True,
        })
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--demo", action="store_true", help="使用演示数据，不联网")
    ap.add_argument("--days", type=int, default=180, help="归档保留天数")
    ap.add_argument("--min-score", type=float, default=6.0)
    ap.add_argument("--max-age-hours", type=float, default=0,
                    help="可选硬窗口：只保留 N 小时内发布的条目，0=关闭（默认）")
    ap.add_argument("--headline-hours", type=float, default=36,
                    help="头条/次条候选的新鲜度窗口（小时），只影响头版选稿")
    ap.add_argument("--summary-limit", type=int, default=120, help="摘要最大字符数，0 表示不生成摘要")
    ap.add_argument("--concurrency", type=int, default=8)
    ap.add_argument("--timeout", type=int, default=15)
    ap.add_argument("--max-per-source", type=int, default=30)
    ap.add_argument("--no-content", action="store_true", help="不抓原文正文")
    ap.add_argument("--no-images", action="store_true", help="不引用原文配图（纯文字刊）")
    ap.add_argument("--content-limit", type=int, default=300, help="最多抓多少篇正文，0=不限")
    ap.add_argument("--content-concurrency", type=int, default=6)
    ap.add_argument("--content-timeout", type=int, default=12)
    ap.add_argument("--content-max-chars", type=int, default=12000, help="单篇正文最大字符数")
    ap.add_argument("--content-cache-days", type=int, default=7, help="C 档正文构建缓存窗口（天），不进 Git")
    ap.add_argument("--fulltext-days", type=int, default=180, help="A 档开放许可源正文存档窗口（天），进 Git")
    ap.add_argument("--site-url", default="", help="站点完整 URL，用于 rss.xml；留空则用相对地址")
    ap.add_argument("--title", default="寰宇中文报")
    args = ap.parse_args()
    errs = validate_sources()
    if errs:
        for x in errs:
            print("[build] 源配置错误：" + x, file=sys.stderr)
        return 2

    now = datetime.now(timezone.utc)
    today = datetime.now(SHANGHAI).date().isoformat()
    want_content = not args.no_content
    want_images = not args.no_images

    if args.demo:
        items = demo_items(now)
        health = {"total_sources": 0, "ok": 0, "empty": 0, "failed": 0,
                  "sources": [], "note": "演示模式，未联网抓取"}
        cstats = {"requested": len(items), "ok": len(items), "failed": 0, "images": 0}
    else:
        items, health, cstats = asyncio.run(collect(
            now, concurrency=args.concurrency, timeout=args.timeout,
            summary_limit=args.summary_limit, max_per_source=args.max_per_source,
            min_score=args.min_score, fetch_content=want_content,
            content_limit=args.content_limit, content_concurrency=args.content_concurrency,
            content_timeout=args.content_timeout, content_max_chars=args.content_max_chars,
            with_images=want_images, max_age_hours=args.max_age_hours,
        ))
    if not want_content:
        for it in items:
            it.pop("paragraphs", None)
        cstats["requested"] = cstats["ok"] = cstats["failed"] = 0
    if not want_images:
        for it in items:
            it["image"] = ""
    cstats["images"] = sum(1 for it in items if it.get("image"))
    cstats["image_mode"] = "hotlink" if want_images else "off"
    health["generated_at"] = iso_now()
    health["content"] = cstats

    # 抓取全失败时沿用上次归档，避免站点被空数据清空
    stale = False
    if not args.demo and not items and (DATA_DIR / "news.json").exists():
        try:
            prev = json.loads((DATA_DIR / "news.json").read_text(encoding="utf-8"))
            if prev.get("items"):
                items, stale = prev["items"], True
                print("[build] 本次抓取 0 条，沿用上次归档数据（stale）")
        except Exception:
            pass
    health["fallback"] = stale

    # 同题聚类：不删稿、不改写，只打 story_id / is_primary / story_size 并选簇内代表
    story_stats = cluster_stories(items)
    health["stories"] = story_stats
    by_story: dict[str, list[dict]] = {}
    for it in items:
        by_story.setdefault(it["story_id"], []).append(it)

    # 时效分层统计：以本期编印时刻与北京时间当日零点为口径，只做可观测，不删条目。
    # 前端据此把头条限制在新鲜窗口内、板块内当日优先、回补稿标「昨日」。
    midnight_bj = now.astimezone(SHANGHAI).replace(hour=0, minute=0, second=0, microsecond=0)
    def _pub(it: dict):
        try:
            return datetime.fromisoformat((it.get("published") or "").replace("Z", "+00:00"))
        except Exception:
            return None
    today_count = today_primaries = headline_eligible = 0
    for it in items:
        t = _pub(it)
        if t is None:
            continue
        is_today = t >= midnight_bj
        primary = it.get("is_primary", True)
        if is_today:
            today_count += 1
            today_primaries += int(primary)
        if primary and (now - t).total_seconds() / 3600 <= args.headline_hours:
            headline_eligible += 1
    fresh = health.setdefault("freshness", {})
    fresh.update({
        "headline_window_hours": args.headline_hours,
        "headline_eligible": headline_eligible,
        "today_count": today_count,
        "today_primaries": today_primaries,
        # 头版预计回补位（估算）：2 条 lead + 9 版 × 4 条，减去当日簇代表
        "backfilled": max(0, 2 + 9 * 4 - today_primaries),
    })

    # 文章页路径写回条目；轻量归档剥离 paragraphs（正文只发到 dist，不进 Git）
    for it in items:
        it["article"] = f"article/{article_id(it['link'])}.html"
        it["has_content"] = bool(it.get("paragraphs"))

    def light(it: dict) -> dict:
        out = {k: v for k, v in it.items() if k != "paragraphs"}
        # 阅读时长按实际抓到的正文字符数估算（中文约 400 字/分钟），无正文则不显示
        chars = sum(len(p) for p in it.get("paragraphs", []))
        out["read_minutes"] = max(1, round(chars / 400)) if chars else 0
        return out

    lite = [light(i) for i in items]

    # —— 三档留存：A 进 Git 长期存档，C 进 7 天构建缓存，B 维持 180 天轻量索引 ——
    # demo 模式完全跳过，避免演示正文被写进 Git 存档或 Actions cache。
    cache: dict[str, dict] = {} if args.demo else prune_cache(load_cache(), args.content_cache_days)
    fulltext: dict[str, dict] = {}
    if not args.demo:
        for f in sorted(FULLTEXT_DIR.glob("*/*.json")):
            try:
                rec = json.loads(f.read_text(encoding="utf-8"))
                fulltext[Path(rec["article"]).stem] = rec
            except Exception:
                continue
        for it in items:
            if not archive_eligible(it):
                continue
            rec = archive_record(it, today, "A")
            write_json(FULLTEXT_DIR / today / f"{article_id(it['link'])}.json", rec)
            fulltext[article_id(it["link"])] = rec
        for it in items:
            if not it.get("paragraphs"):
                continue
            aid = article_id(it["link"])
            if aid in fulltext:          # A 档不重复进 C 档
                continue
            cache[aid] = archive_record(it, today, "C")
        prune_fulltext(args.fulltext_days)
        write_json(CACHE_FILE, {
            "updated": iso_now(), "days": args.content_cache_days, "items": cache,
        })
    archived = {**cache, **fulltext}      # A 档优先覆盖同 id 的 C 档记录
    health["archive"] = {
        "index_days": args.days, "fulltext_days": args.fulltext_days,
        "content_cache_days": args.content_cache_days,
        "fulltext_items": len(fulltext), "cache_items": len(cache),
        "archived_articles": len(archived),
    }

    write_json(DATA_DIR / "news.json", {
        "generated_at": iso_now(), "date": today, "count": len(lite),
        "sources": sorted({i["source"] for i in lite}), "items": lite,
        "demo": bool(args.demo), "stale": stale, "with_content": want_content,
        "with_images": want_images, "image_mode": cstats["image_mode"],
        "stories": story_stats["stories"], "dup_ratio": story_stats["dup_ratio"],
    })
    if not stale:
        write_json(DAILY_DIR / f"{today}.json", {
            "date": today, "generated_at": iso_now(), "count": len(lite), "items": lite,
        })
    write_json(DATA_DIR / "health.json", health)
    prune_archive(args.days)
    dates = sorted((f.stem for f in DAILY_DIR.glob("*.json")), reverse=True)
    write_json(DATA_DIR / "archive.json", {"dates": dates, "retained_days": args.days})

    # 站点产物
    if DIST.exists():
        shutil.rmtree(DIST)
    copy_tree(FRONTEND, DIST)
    (DIST / "article-template.html").unlink(missing_ok=True)
    (DIST / "data").mkdir(parents=True, exist_ok=True)
    for name in ("news.json", "archive.json", "health.json"):
        shutil.copyfile(DATA_DIR / name, DIST / "data" / name)
    copy_tree(DAILY_DIR, DIST / "data" / "daily")

    # 读报模式数据：纯文本正文，只随站点发布、不写进 Git 归档
    reading = [{
        "article": it["article"], "title": it["title"], "link": it["link"],
        "source": it["source"], "category": it.get("category", ""),
        "region": it.get("region", ""), "published": it["published"],
        "score": it["score"], "summary": it.get("summary", ""),
        "image": it.get("image", ""), "paragraphs": it.get("paragraphs", []),
        "story_id": it["story_id"], "is_primary": it["is_primary"],
        "story_size": it["story_size"],
    } for it in items]
    write_json(DIST / "data" / "reading.json", {
        "generated_at": iso_now(), "date": today, "count": len(reading),
        "with_content": want_content, "items": reading,
    })

    # 逐篇生成静态文章页
    (DIST / "article").mkdir(parents=True, exist_ok=True)
    template = TEMPLATE.read_text(encoding="utf-8")
    made = 0
    total = len(items)
    # 连读队列按事件去重：只跳到「下一个不同 story_id 的簇代表」，
    # 手动上一篇/下一篇仍保持完整顺序，不改变阅读路径语义。
    primary_order = [(i, Path(it["article"]).name) for i, it in enumerate(items)
                     if it.get("is_primary", True)]
    ptr = 0
    next_story: dict[int, str] = {}
    for idx in range(total):
        while ptr < len(primary_order) and primary_order[ptr][0] <= idx:
            ptr += 1
        if ptr < len(primary_order):
            next_story[idx] = "./" + primary_order[ptr][1]
    for idx, it in enumerate(items):
        prev_url = f"./{Path(items[idx - 1]['article']).name}" if idx > 0 else ""
        next_url = f"./{Path(items[idx + 1]['article']).name}" if idx + 1 < total else ""
        prev_title = items[idx - 1]["title"] if idx > 0 else ""
        next_title = items[idx + 1]["title"] if idx + 1 < total else ""
        p = DIST / it["article"]
        p.write_text(render_article(it, template, pos=idx + 1, total=total,
                                   prev_url=prev_url, next_url=next_url,
                                   prev_title=prev_title, next_title=next_title,
                                   next_story_url=next_story.get(idx, ""),
                                   peers=by_story.get(it["story_id"], [])), encoding="utf-8")
        made += 1

    # 存档正文（A 开放许可 + C 七天缓存）一并渲染成文章页，往期条目因此可回读。
    # 这些页面每次构建重新生成，C 档不进 Git 提交历史；A 档数据进 Git、页面仍在 dist。
    for aid, rec in archived.items():
        p = DIST / "article" / f"{aid}.html"
        if p.exists():
            continue                      # 本期已生成带翻篇/同题块的完整版
        tier = rec.get("tier", "C")
        note = (f"开放许可存档 · 许可 {rec.get('license', '')} · 收录于 {rec.get('date', '')}"
                if tier == "A" else
                f"往期正文缓存 · 收录于 {rec.get('date', '')} · 仅保留 {args.content_cache_days} 天")
        if rec.get("excerpt"):
            note += " · 本站为节选，全文请见原文"
        p.write_text(render_article(rec, template, pos=1, total=1, archive_note=note),
                     encoding="utf-8")
    write_json(DIST / "data" / "fulltext-index.json", {
        "generated_at": iso_now(),
        "days": {"fulltext": args.fulltext_days, "cache": args.content_cache_days},
        "count": len(archived),
        "articles": {
            aid: {"date": r.get("date", ""), "tier": r.get("tier", "C"),
                  "license": r.get("license", ""), "excerpt": bool(r.get("excerpt"))}
            for aid, r in archived.items()
        },
    })

    (DIST / "rss.xml").write_text(
        build_rss(items, args.title, args.site_url or "./"), encoding="utf-8")

    print(f"[build] {today} 条目 {len(items)} 条 → 独立事件 {story_stats['stories']} 个 "
          f"（重复率 {story_stats['dup_ratio']}, {story_stats['clusters']} 个同题簇，最大 {story_stats['largest']} 家） | 源健康 "
          f"ok={health['ok']} empty={health['empty']} failed={health['failed']} / {health['total_sources']}")
    if want_content:
        print(f"[content] 正文 {cstats['ok']}/{cstats['requested']} 篇成功，{cstats['failed']} 篇降级 | 生成文章页 {made} 个")
    mode_note = "仅热链引用、不下载不缓存" if want_images else "已关闭配图"
    print(f"[images] 配图 {cstats['images']}/{len(items)} 条（{cstats['image_mode']}：{mode_note}）")
    a = health["archive"]
    print(f"[archive] A 开放许可存档 {a['fulltext_items']} 篇（{a['fulltext_days']} 天，进 Git） / "
          f"C 正文缓存 {a['cache_items']} 篇（{a['content_cache_days']} 天，不进 Git） / "
          f"B 轻量索引 {a['index_days']} 天 | 可回读文章页 {a['archived_articles']} 个")
    if health.get("failed"):
        for h in health["sources"]:
            if h["status"] == "failed":
                print(f"  ! {h['name']}: {h['error']}")
    print(f"[build] 站点产物 -> {DIST}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

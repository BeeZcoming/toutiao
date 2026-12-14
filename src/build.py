"""
构建入口：抓取 -> 归档 JSON -> 生成静态站点 dist/ -> 生成 rss.xml。

用法：
    python src/build.py                    # 正常抓取（CI 用这个）
    python src/build.py --demo             # 用内置演示数据，本地无网络也能预览
    python src/build.py --summary-limit 0  # 关闭摘要，只留标题+链接+署名
    python src/build.py --days 90          # 归档保留 90 天
"""
from __future__ import annotations

import argparse
import asyncio
import json
import shutil
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

from fetcher import collect  # noqa: E402

SHANGHAI = timezone(timedelta(hours=8))
DATA_DIR = ROOT / "content" / "data"
DAILY_DIR = DATA_DIR / "daily"
FRONTEND = ROOT / "frontend"
DIST = ROOT / "dist"


def iso_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def demo_items(now: datetime) -> list[dict]:
    """仅用于本地预览与 CI 冒烟测试的演示条目，不代表真实新闻。"""
    raw = [
        ("多国领导人就区域合作议题举行会谈并发布联合声明", "国际", "联合早报", "中文国际", "新加坡", 16.0),
        ("央行宣布下调基准利率，市场关注后续汇率走势", "财经", "FT中文网", "中文国际", "英国", 15.0),
        ("研究团队发布新一代开源大模型，推理成本显著下降", "科技", "量子位", "财经科技", "中国大陆", 14.0),
        ("联合国机构发布年度全球经济展望报告", "国际", "BBC News 中文", "中文国际", "英国", 13.0),
        ("多地迎来强降雨天气，气象部门发布预警通报", "社会", "澎湃新闻", "中国大陆", "中国大陆", 12.0),
        ("半导体厂商公布最新季度财报，营收创历史新高", "财经", "日经中文网", "中文国际", "日本", 11.5),
        ("天文学家公布新一轮深空观测结果", "科学", "果壳", "科学科普", "中国大陆", 10.0),
        ("亚洲区预选赛结束，两队获得晋级资格", "体育", "共同网", "中文国际", "日本", 9.0),
    ]
    out = []
    for i, (title, cat, src, group, region, score) in enumerate(raw):
        out.append({
            "title": title,
            "link": "https://example.com/demo-article-" + str(i + 1),
            "summary": "这是演示摘要，仅用于预览排版效果；正式运行时摘要来自源站的简短描述字段。",
            "source": src, "group": group, "region": region,
            "published": (now - timedelta(hours=i * 2)).isoformat().replace("+00:00", "Z"),
            "time_estimated": False, "category": cat, "score": score, "demo": True,
        })
    return out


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


def build_rss(items: list[dict], title: str, site_url: str) -> str:
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0"><channel>',
        f"<title>{escape(title)}</title>",
        f"<link>{escape(site_url)}</link>",
        "<description>全球中文新闻聚合导读：仅提供标题、极短摘要与原文链接，版权归原作者及原媒体所有</description>",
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


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--demo", action="store_true", help="使用演示数据，不联网")
    ap.add_argument("--days", type=int, default=180, help="归档保留天数")
    ap.add_argument("--min-score", type=float, default=6.0)
    ap.add_argument("--summary-limit", type=int, default=120, help="摘要最大字符数，0 表示不生成摘要")
    ap.add_argument("--concurrency", type=int, default=8)
    ap.add_argument("--timeout", type=int, default=15)
    ap.add_argument("--max-per-source", type=int, default=30)
    ap.add_argument("--site-url", default="", help="站点完整 URL，用于 rss.xml；留空则用相对地址")
    ap.add_argument("--title", default="全球中文新闻导读")
    args = ap.parse_args()

    now = datetime.now(timezone.utc)
    today = datetime.now(SHANGHAI).date().isoformat()

    if args.demo:
        items = demo_items(now)
        health = {"total_sources": 0, "ok": 0, "empty": 0, "failed": 0,
                  "sources": [], "note": "演示模式，未联网抓取"}
    else:
        items, health = asyncio.run(collect(
            now, concurrency=args.concurrency, timeout=args.timeout,
            summary_limit=args.summary_limit, max_per_source=args.max_per_source,
            min_score=args.min_score,
        ))
    health["generated_at"] = iso_now()

    # 抓取全失败（网络抖动 / 源集体 403）时沿用上次归档，避免站点被空数据清空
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

    # 归档（Git 持久化）
    write_json(DATA_DIR / "news.json", {
        "generated_at": iso_now(), "date": today, "count": len(items),
        "sources": sorted({i["source"] for i in items}), "items": items,
        "demo": bool(args.demo), "stale": stale,
    })
    if not stale:
        write_json(DAILY_DIR / f"{today}.json", {
            "date": today, "generated_at": iso_now(), "count": len(items), "items": items,
        })
    write_json(DATA_DIR / "health.json", health)
    prune_archive(args.days)
    dates = sorted((f.stem for f in DAILY_DIR.glob("*.json")), reverse=True)
    write_json(DATA_DIR / "archive.json", {"dates": dates, "retained_days": args.days})

    # 站点产物
    if DIST.exists():
        shutil.rmtree(DIST)
    copy_tree(FRONTEND, DIST)
    (DIST / "data").mkdir(parents=True, exist_ok=True)
    for name in ("news.json", "archive.json", "health.json"):
        shutil.copyfile(DATA_DIR / name, DIST / "data" / name)
    copy_tree(DAILY_DIR, DIST / "data" / "daily")
    (DIST / "rss.xml").write_text(
        build_rss(items, args.title, args.site_url or "./"), encoding="utf-8")

    print(f"[build] {today} 条目 {len(items)} 条 | 源健康 "
          f"ok={health['ok']} empty={health['empty']} failed={health['failed']} / {health['total_sources']}")
    if health.get("failed"):
        for h in health["sources"]:
            if h["status"] == "failed":
                print(f"  ! {h['name']}: {h['error']}")
    print(f"[build] 站点产物 -> {DIST}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""
新闻源与分类配置。

维护提示：
1. 失效的源把 enabled 设为 False，或直接删掉，不要留着拖慢每次抓取。
2. FeedX 驱动的中文国际媒体源来自 awesome-newsCN-feeds 社区 OPML 列表，
   属于第三方中转，可能随时下线；每次构建会生成 health.json 报告存活率。
3. 标注「需自检」的公开 feed 请先看 health.json 的 ok 字段再决定是否保留。
4. 没有官方 RSS 的站点，可换成自架 RSSHub 路由（示例见文件末尾）。
5. 体育/文化垂直源授权未确认，默认 content: False + enabled: False；
   逐项开之前先看 health.json 的 status/count，别为了填版面跳过授权判断。
6. content: False 的依据来自各源正文页尾部版权声明（中央社「非經授權，不得轉載、
   公開播送或公開傳輸及利用」、德国之声「如无特别授权不得擅自使用」、
   澎湃/上海东方报业「© 2014-2026」、法广订阅与授权声明）。这类源只做索引，
   其 APP 推广、备案号等站点外壳自然不会出现在文章页。
7. 段落级噪声过滤只作用于展示层：A 档开放许可源原样不动，权利声明一律保留。

字段说明（均为可选，不写时按括号里的默认值处理）：
  enabled      (True)  是否参与本期抓取；collect() 会过滤掉 False 的源
  content      (True)  是否允许对该源条目抓取原文正文；False 时该源只做
                       标题 + 摘要 + 原文链接 + 署名，文章页显示「前往原文」
  feed_origin         仅作技术标记：official / thirdparty / selfhost，
                       便于在 health.json 里按来源类型统计，不参与评分
  license             A 档（开放许可源）的许可标识。只有填了它才能 archive_full，
                       build.py 会校验，防止手滑把禁止转载的源塞进长期存档。
  archive_full (False) 是否把该源正文写进 content/data/fulltext/ 长期存档。
                       B/C 档源不填，正文只进当期站点与 7 天构建缓存。

三档留存：
  A 开放许可源：正文进 Git 长期存档（--fulltext-days，默认 180）
  B 全部源：轻量索引进 Git（--days，默认 180），无 paragraphs
  C 其余源正文：只进 Actions cache 的 .content-cache/，7 天窗口，不进 Git
"""
from __future__ import annotations

# weight: 来源权威度 1~5，参与重要性评分；group 仅用于页面展示分组
SOURCES: list[dict] = [
    # —— 中文国际媒体（FeedX 中转，来自 awesome-newsCN-feeds）——
    # 以下 13 项按 2026-12-14 health.json（13 ok / 3 empty / 6 failed）标注 enabled；
    # 中转源恢复后把 enabled 改回 True 即可，无需改其它文件。
    {"name": "BBC News 中文", "url": "https://feedx.net/rss/bbc.xml", "group": "中文国际", "region": "英国", "weight": 5, "enabled": True, "content": True, "feed_origin": "thirdparty"},
    {"name": "纽约时报中文网", "url": "https://feedx.net/rss/nytimes.xml", "group": "中文国际", "region": "美国", "weight": 5, "enabled": True, "content": True, "feed_origin": "thirdparty"},
    {"name": "FT中文网", "url": "https://feedx.net/rss/ft.xml", "group": "中文国际", "region": "英国", "weight": 5, "enabled": False, "content": True, "feed_origin": "thirdparty"},          # 12-14: 404
    {"name": "路透中文网", "url": "https://feedx.net/rss/reuters.xml", "group": "中文国际", "region": "英国", "weight": 5, "enabled": False, "content": True, "feed_origin": "thirdparty"},   # 12-14: 404
    # 以下 4 家从正文页尾部声明核到明确禁止转载/公开传输/擅自使用，
    # 只做 B 档索引（标题 + 摘要 + 原文链接 + 署名），文章页引导前往原文。
    {"name": "法国国际广播电台", "url": "https://feedx.net/rss/rfi.xml", "group": "中文国际", "region": "法国", "weight": 4, "enabled": True, "content": False, "feed_origin": "thirdparty"},
    {"name": "德国之声", "url": "https://feedx.net/rss/dw.xml", "group": "中文国际", "region": "德国", "weight": 4, "enabled": True, "content": False, "feed_origin": "thirdparty"},
    {"name": "俄罗斯卫星通讯社", "url": "https://feedx.net/rss/sputnik.xml", "group": "中文国际", "region": "俄罗斯", "weight": 3, "enabled": True, "content": True, "feed_origin": "thirdparty"},
    {"name": "联合早报", "url": "https://feedx.net/rss/zaobaotoday.xml", "group": "中文国际", "region": "新加坡", "weight": 5, "enabled": False, "content": True, "feed_origin": "thirdparty"}, # 12-14: 404
    {"name": "朝鲜日报网", "url": "https://feedx.net/rss/chosun.xml", "group": "中文国际", "region": "韩国", "weight": 3, "enabled": True, "content": True, "feed_origin": "thirdparty"},
    {"name": "共同网", "url": "https://feedx.net/rss/kyodo.xml", "group": "中文国际", "region": "日本", "weight": 4, "enabled": True, "content": True, "feed_origin": "thirdparty"},
    {"name": "朝日新闻", "url": "https://feedx.net/rss/asahi.xml", "group": "中文国际", "region": "日本", "weight": 4, "enabled": False, "content": True, "feed_origin": "thirdparty"},     # 12-14: 404
    {"name": "日经中文网", "url": "https://feedx.net/rss/nikkei.xml", "group": "中文国际", "region": "日本", "weight": 4, "enabled": True, "content": True, "feed_origin": "thirdparty"},
    {"name": "中央社", "url": "https://feedx.net/rss/cna.xml", "group": "中文国际", "region": "中国台湾", "weight": 4, "enabled": True, "content": False, "feed_origin": "thirdparty"},
    {"name": "澎湃新闻", "url": "https://feedx.net/rss/thepaper.xml", "group": "中国大陆", "region": "中国大陆", "weight": 5, "enabled": True, "content": False, "feed_origin": "thirdparty"},

    # —— 用户新增：第一方域名，尚未在真实环境验证，上线后看 health.json ——
    # A 档：许可明确允许全文转载/再分发，正文才允许长期进 Git 存档。
    # UN News 许可条件：整篇刊出、不编辑、适当署名、回链 news.un.org、非商业。
    # 全球之声中文为 CC BY 3.0（署名即可）；其部分转载稿另标 CC BY-NC-ND，
    # build.py 会按条目标记跳过这类例外，不擅自长期存档。
    {"name": "全球之声中文", "url": "https://zh.globalvoices.org/feed/", "group": "中文国际", "region": "国际", "weight": 4,
     "enabled": True, "content": True, "feed_origin": "official",
     "license": "cc-by-3.0", "archive_full": True},
    {"name": "美国之音中文", "url": "https://www.voachinese.com/api/zmgqpe", "group": "中文国际", "region": "美国", "weight": 5,
     "enabled": True, "content": True, "feed_origin": "official"},
    {"name": "联合国新闻中文", "url": "https://news.un.org/feed/subscribe/zh/news/all/rss.xml", "group": "国际组织", "region": "联合国", "weight": 5,
     "enabled": True, "content": True, "feed_origin": "official",
     "license": "un-news-verbatim", "archive_full": True},

    # —— 公开 feed（需自检，失效就关掉）——
    {"name": "36氪", "url": "https://36kr.com/feed", "group": "财经科技", "region": "中国大陆", "weight": 3, "enabled": False, "content": True, "feed_origin": "official"},          # 12-14: empty
    {"name": "IT之家", "url": "https://www.ithome.com/rss/", "group": "财经科技", "region": "中国大陆", "weight": 3, "enabled": True, "content": True, "feed_origin": "official"},
    {"name": "爱范儿", "url": "https://www.ifanr.com/feed", "group": "财经科技", "region": "中国大陆", "weight": 3, "enabled": True, "content": True, "feed_origin": "official"},
    {"name": "少数派", "url": "https://sspai.com/feed", "group": "财经科技", "region": "中国大陆", "weight": 2, "enabled": True, "content": True, "feed_origin": "official"},
    {"name": "量子位", "url": "https://www.qbitai.com/feed", "group": "财经科技", "region": "中国大陆", "weight": 3, "enabled": False, "content": True, "feed_origin": "official"},        # 12-14: 403
    {"name": "机器之心", "url": "https://www.jiqizhixin.com/rss", "group": "财经科技", "region": "中国大陆", "weight": 3, "enabled": False, "content": True, "feed_origin": "official"},  # 12-14: empty
    {"name": "果壳", "url": "https://www.guokr.com/rss/", "group": "科学科普", "region": "中国大陆", "weight": 3, "enabled": False, "content": True, "feed_origin": "official"},        # 12-14: 404
    {"name": "知乎每日精选", "url": "https://www.zhihu.com/rss", "group": "科学科普", "region": "中国大陆", "weight": 2, "enabled": False, "content": True, "feed_origin": "official"},  # 12-14: empty

    # —— 体育 / 文化垂直源（官方第一方、繁体中文）——
    # 补「体育」「文化」两个长期偏薄的版面。授权口径未确认，一律 content: False：
    # 只做标题 + 摘要 + 原文链接 + 署名（B 档索引），不抓正文、不进 A 档长期存档。
    # 地址来自明报官方「RSS連結」页与香港电台官方「訂閱RSS」页。
    # 灰度项：先跑一期看 health.json 的 status/count，再逐项把 enabled 改 True。
    {"name": "明报·体育", "url": "https://news.mingpao.com/rss/pns/s00015.xml", "group": "港台权威", "region": "中国香港", "weight": 3,
     "enabled": False, "content": False, "feed_origin": "official"},
    {"name": "明报·娱乐", "url": "https://news.mingpao.com/rss/pns/s00016.xml", "group": "港台权威", "region": "中国香港", "weight": 3,
     "enabled": False, "content": False, "feed_origin": "official"},
    {"name": "明报·副刊", "url": "https://news.mingpao.com/rss/pns/s00005.xml", "group": "港台权威", "region": "中国香港", "weight": 3,
     "enabled": False, "content": False, "feed_origin": "official"},
    {"name": "明报·作家专栏", "url": "https://news.mingpao.com/rss/pns/s00018.xml", "group": "港台权威", "region": "中国香港", "weight": 2,
     "enabled": False, "content": False, "feed_origin": "official"},
    {"name": "香港电台·体育", "url": "https://rthk.hk/rthk/news/rss/c_expressnews_csport.xml", "group": "港台权威", "region": "中国香港", "weight": 3,
     "enabled": False, "content": False, "feed_origin": "official"},
]

# 分类 -> 关键词。命中数最多的类别胜出，平手按 CATEGORY_PRIORITY 顺序。
CATEGORIES: dict[str, list[str]] = {
    "时政": ["政府", "国务院", "主席", "总统", "议会", "国会", "选举", "政策", "法规", "条例", "会议", "峰会", "会晤", "外交", "领导人", "人大", "政治局"],
    "国际": ["国际", "全球", "联合国", "海外", "欧盟", "北约", "美国", "日本", "俄罗斯", "乌克兰", "以色列", "伊朗", "朝鲜", "韩国", "英国", "法国", "德国", "东南亚", "关税", "制裁", "停火"],
    "财经": ["经济", "财经", "市场", "股市", "股价", "央行", "降息", "加息", "汇率", "人民币", "美元", "GDP", "通胀", "财报", "营收", "融资", "收购", "IPO", "上市", "楼市", "房价", "消费", "贸易"],
    "科技": ["AI", "人工智能", "大模型", "芯片", "半导体", "算力", "开源", "模型", "谷歌", "OpenAI", "英伟达", "苹果", "华为", "小米", "手机", "操作系统", "开发者", "机器人", "自动驾驶", "量子"],
    "科学": ["研究", "科学家", "论文", "实验", "天文", "航天", "卫星", "NASA", "物理", "生物", "医学", "气候", "科普", "发现"],
    "军事": ["军事", "军方", "演习", "导弹", "战机", "航母", "国防", "部队", "武器", "冲突", "战事"],
    "社会": ["社会", "事故", "地震", "台风", "暴雨", "火灾", "通报", "警方", "调查", "案件", "交通", "教育", "医疗", "民生"],
    # 垂直版面补词：让体育/文化稿不被「国际」里的国家名抢走，也不被 min-score 误杀
    "体育": ["体育", "足球", "篮球", "奥运", "世界杯", "联赛", "夺冠", "比赛", "球员", "赛季",
             "决赛", "晋级", "锦标赛", "国家队", "乒超", "中超", "CBA", "NBA", "金牌", "纪录", "教练", "球迷"],
    "文化": ["文化", "电影", "音乐", "艺术", "书", "展览", "游戏", "影视", "文学", "遗产",
             "非遗", "文物", "考古", "博物馆", "书展", "影展", "导演", "作家", "专辑", "演出", "剧集", "画廊"],
}
CATEGORY_PRIORITY = list(CATEGORIES.keys())

# 高信号词：命中越多，重要性评分越高
IMPORTANCE_KEYWORDS = [
    "宣布", "签署", "会晤", "决议", "制裁", "发布", "上调", "下调", "创纪录", "首次",
    "突发", "声明", "协议", "选举", "峰会", "降息", "加息", "财报", "收购", "获批",
    "上线", "开源", "事故", "地震", "台风", "遇难", "停火", "突破", "批准", "通过",
    "警告", "辞职", "就任", "会谈", "禁令", "解禁", "涨价", "降价", "创历史", "破纪录",
    # 体育/文化向：评分校准，避免垂直稿因缺高信号词被 --min-score 6.0 筛掉
    "夺冠", "晋级", "首映", "获奖", "开幕", "闭幕", "揭晓", "入选", "卫冕", "夺冠热门",
]

# 分类条只显示本期实际有内容的类目；固定顺序以此为基准，新类目追加在后。
# 与 CATEGORIES 的键保持一致，前端 shell.js 另有一份兜底顺序。

# —— 一键开关：正文页已核到明确禁止转载声明的 4 家 ——
# True（默认，合规取向）：这 4 家只做索引，不抓正文。
# False：全部恢复抓正文，用于本地验证「正文变少是否由这 4 家造成」或临时排障；
#        注意这会把已核实的授权风险带回来，验证完请改回 True。
RESTRICTED_INDEX = True
RESTRICTED_INDEX_SOURCES = ("法国国际广播电台", "德国之声", "中央社", "澎湃新闻")
for _s in SOURCES:
    if _s["name"] in RESTRICTED_INDEX_SOURCES:
        _s["content"] = False if RESTRICTED_INDEX else True


def validate_sources() -> list[str]:
    """返回配置错误列表；build.py 在启用长期存档前调用，避免把禁止转载源塞进 Git。"""
    errs = []
    for s in SOURCES:
        if s.get("archive_full") and not s.get("license"):
            errs.append(f"{s['name']}: archive_full=True 必须同时提供 license")
        if s.get("license") and s.get("feed_origin") == "thirdparty":
            errs.append(f"{s['name']}: 第三方中转源不应直接标开放许可")
        if s.get("archive_full") and s.get("content") is False:
            errs.append(f"{s['name']}: content=False 的源不得 archive_full")
    return errs


# 可选：自架 RSSHub 后，把下面这类地址按需补进 SOURCES（feed_origin 标 selfhost）
# {"name": "某平台日报", "url": "https://your-rsshub.example.com/weibo/user/123456",
#  "group": "社交媒体", "region": "中国大陆", "weight": 2, "feed_origin": "selfhost"},

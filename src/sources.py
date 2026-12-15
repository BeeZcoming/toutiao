"""
新闻源与分类配置。

维护提示：
1. 失效的源把 enabled 设为 False，或直接删掉，不要留着拖慢每次抓取。
2. FeedX 驱动的中文国际媒体源来自 awesome-newsCN-feeds 社区 OPML 列表，
   属于第三方中转，可能随时下线；每次构建会生成 health.json 报告存活率。
3. 标注「需自检」的公开 feed 请先看 health.json 的 ok 字段再决定是否保留。
4. 没有官方 RSS 的站点，可换成自架 RSSHub 路由（示例见文件末尾）。
"""
from __future__ import annotations

# weight: 来源权威度 1~5，参与重要性评分；group 仅用于页面展示分组
SOURCES: list[dict] = [
    # —— 中文国际媒体（FeedX 中转，来自 awesome-newsCN-feeds）——
    {"name": "BBC News 中文", "url": "https://feedx.net/rss/bbc.xml", "group": "中文国际", "region": "英国", "weight": 5},
    {"name": "纽约时报中文网", "url": "https://feedx.net/rss/nytimes.xml", "group": "中文国际", "region": "美国", "weight": 5},
    {"name": "FT中文网", "url": "https://feedx.net/rss/ft.xml", "group": "中文国际", "region": "英国", "weight": 5},
    {"name": "路透中文网", "url": "https://feedx.net/rss/reuters.xml", "group": "中文国际", "region": "英国", "weight": 5},
    {"name": "法国国际广播电台", "url": "https://feedx.net/rss/rfi.xml", "group": "中文国际", "region": "法国", "weight": 4},
    {"name": "德国之声", "url": "https://feedx.net/rss/dw.xml", "group": "中文国际", "region": "德国", "weight": 4},
    {"name": "俄罗斯卫星通讯社", "url": "https://feedx.net/rss/sputnik.xml", "group": "中文国际", "region": "俄罗斯", "weight": 3},
    {"name": "联合早报", "url": "https://feedx.net/rss/zaobaotoday.xml", "group": "中文国际", "region": "新加坡", "weight": 5},
    {"name": "朝鲜日报网", "url": "https://feedx.net/rss/chosun.xml", "group": "中文国际", "region": "韩国", "weight": 3},
    {"name": "共同网", "url": "https://feedx.net/rss/kyodo.xml", "group": "中文国际", "region": "日本", "weight": 4},
    {"name": "朝日新闻", "url": "https://feedx.net/rss/asahi.xml", "group": "中文国际", "region": "日本", "weight": 4},
    {"name": "日经中文网", "url": "https://feedx.net/rss/nikkei.xml", "group": "中文国际", "region": "日本", "weight": 4},
    {"name": "中央社", "url": "https://feedx.net/rss/cna.xml", "group": "中文国际", "region": "中国台湾", "weight": 4},
    {"name": "澎湃新闻", "url": "https://feedx.net/rss/thepaper.xml", "group": "中国大陆", "region": "中国大陆", "weight": 5},

# 全球之声中文
{
    "name": "全球之声中文",
    "url": "https://zh.globalvoices.org/feed/",
    "group": "中文国际",
    "region": "国际",
    "weight": 4,
}

# 美国之音中文
{
    "name": "美国之音中文",
    "url": "https://www.voachinese.com/api/zmgqpe$ezq",
    "group": "中文国际",
    "region": "美国",
    "weight": 5,
}

# 联合国新闻中文
{
    "name": "联合国新闻中文",
    "url": "https://news.un.org/feed/subscribe/zh/news/all/rss.xml",
    "group": "国际组织",
    "region": "联合国",
    "weight": 5,
}
   
    # —— 公开 feed（需自检，失效就关掉）——
    {"name": "36氪", "url": "https://36kr.com/feed", "group": "财经科技", "region": "中国大陆", "weight": 3},
    {"name": "IT之家", "url": "https://www.ithome.com/rss/", "group": "财经科技", "region": "中国大陆", "weight": 3},
    {"name": "爱范儿", "url": "https://www.ifanr.com/feed", "group": "财经科技", "region": "中国大陆", "weight": 3},
    {"name": "少数派", "url": "https://sspai.com/feed", "group": "财经科技", "region": "中国大陆", "weight": 2},
    {"name": "量子位", "url": "https://www.qbitai.com/feed", "group": "财经科技", "region": "中国大陆", "weight": 3},
    {"name": "机器之心", "url": "https://www.jiqizhixin.com/rss", "group": "财经科技", "region": "中国大陆", "weight": 3},
    {"name": "果壳", "url": "https://www.guokr.com/rss/", "group": "科学科普", "region": "中国大陆", "weight": 3},
    {"name": "知乎每日精选", "url": "https://www.zhihu.com/rss", "group": "科学科普", "region": "中国大陆", "weight": 2},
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
    "体育": ["体育", "足球", "篮球", "奥运", "世界杯", "联赛", "夺冠", "比赛", "球员", "赛季"],
    "文化": ["文化", "电影", "音乐", "艺术", "书", "展览", "游戏", "影视", "文学", "遗产"],
}
CATEGORY_PRIORITY = list(CATEGORIES.keys())

# 高信号词：命中越多，重要性评分越高
IMPORTANCE_KEYWORDS = [
    "宣布", "签署", "会晤", "决议", "制裁", "发布", "上调", "下调", "创纪录", "首次",
    "突发", "声明", "协议", "选举", "峰会", "降息", "加息", "财报", "收购", "获批",
    "上线", "开源", "事故", "地震", "台风", "遇难", "停火", "突破", "批准", "通过",
    "警告", "辞职", "就任", "会谈", "禁令", "解禁", "涨价", "降价", "创历史", "破纪录",
]

# 可选：自架 RSSHub 后，把下面这类地址按需补进 SOURCES
# {"name": "某平台日报", "url": "https://your-rsshub.example.com/weibo/user/123456",
#  "group": "社交媒体", "region": "中国大陆", "weight": 2},

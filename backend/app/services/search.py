import logging
from html.parser import HTMLParser
from urllib.parse import parse_qs, unquote, urlparse

import httpx

from ..config import get_settings

logger = logging.getLogger(__name__)

DDG_URL = "https://html.duckduckgo.com/html/"
SEARCH_TIMEOUT_SECONDS = 5.0
MAX_RESULTS = 5


class _DuckDuckGoParser(HTMLParser):
    """从 DuckDuckGo HTML 版页面提取标题、链接与摘要。"""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.results: list[dict[str, str]] = []
        self._field: str | None = None
        self._field_tag: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {key: (value or "") for key, value in attrs}
        classes = attr_map.get("class", "").split()

        if tag == "a" and "result__a" in classes:
            self.results.append(
                {"title": "", "url": attr_map.get("href", ""), "snippet": ""}
            )
            self._field = "title"
            self._field_tag = tag
        elif tag in ("a", "div", "td") and "result__snippet" in classes:
            if self.results and not self.results[-1]["snippet"]:
                self._field = "snippet"
                self._field_tag = tag

    def handle_data(self, data: str) -> None:
        if self._field and self.results:
            self.results[-1][self._field] += data

    def handle_endtag(self, tag: str) -> None:
        if self._field and tag == self._field_tag:
            self._field = None
            self._field_tag = None


def _normalize_url(url: str) -> str:
    url = url.strip()
    if url.startswith("//"):
        url = "https:" + url
    if "duckduckgo.com/l/" in url:
        query = parse_qs(urlparse(url).query)
        uddg = query.get("uddg")
        if uddg:
            return unquote(uddg[0])
    return url


def mock_search_results(query: str) -> list[dict[str, str]]:
    q = query.strip()[:30]
    return [
        {
            "title": f"【模拟搜索】{q} - 概念概述",
            "url": "https://example.com/search/overview",
            "snippet": f"这是一条关于「{q}」的模拟搜索结果摘要，用于在搜索服务不可用时展示联网搜索流程。",
        },
        {
            "title": f"【模拟搜索】{q} - 实践指南",
            "url": "https://example.com/search/guide",
            "snippet": f"该条目汇总了与「{q}」相关的常见用法与实践建议，内容为模拟数据。",
        },
        {
            "title": f"【模拟搜索】{q} - 常见问题",
            "url": "https://example.com/search/faq",
            "snippet": f"这里列出与「{q}」有关的常见问题及解答，仅用于演示来源卡片展示。",
        },
    ]


def search_web(query: str) -> list[dict[str, str]]:
    """联网搜索：MOCK_LLM 模式直接返回 mock；否则请求 DuckDuckGo，失败降级为 mock。"""
    settings = get_settings()
    if settings.MOCK_LLM:
        return mock_search_results(query)

    try:
        response = httpx.get(
            DDG_URL,
            params={"q": query},
            timeout=SEARCH_TIMEOUT_SECONDS,
            follow_redirects=True,
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
                )
            },
        )
        response.raise_for_status()
        parser = _DuckDuckGoParser()
        parser.feed(response.text)

        results: list[dict[str, str]] = []
        for item in parser.results:
            title = " ".join(item["title"].split())
            url = _normalize_url(item["url"])
            snippet = " ".join(item["snippet"].split())
            if not title or not url:
                continue
            results.append({"title": title, "url": url, "snippet": snippet})
            if len(results) >= MAX_RESULTS:
                break

        if results:
            return results
        logger.warning("DuckDuckGo 未返回可解析结果，降级为模拟搜索")
    except Exception as exc:  # 网络错误、超时、解析失败均降级
        logger.warning("联网搜索失败，降级为模拟搜索：%s", exc)

    return mock_search_results(query)

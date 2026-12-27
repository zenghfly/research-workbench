"""Generate first-level navigation from the same records used for search and export."""
from html import escape
from itertools import groupby
import json
import re

PLACEHOLDER = b"<!--WB_PAGE_NAV-->"


def render_navigation(template, catalog):
    pages = json.loads(catalog)["pages"]
    ids = [page["id"] for page in pages]
    if len(ids) != len(set(ids)) or not all(re.fullmatch(r"[a-z][a-z0-9-]+", key) for key in ids):
        raise ValueError("一级页面标识重复或格式不正确。")
    panel_tags = re.findall(rb"<section\b[^>]*\bdata-panel\b[^>]*>", template, re.I)
    panels = [re.search(rb'\bid="([^"]+)"', tag)[1].decode("ascii") for tag in panel_tags]
    if sorted(panels) != sorted(ids) or "home" not in ids or template.count(PLACEHOLDER) != 1:
        raise ValueError("页面注册表与实际面板不一致。")
    out = []
    group_names = set()
    for i, (group, rows) in enumerate(groupby(pages, lambda p: p["nav_group"])):
        if not group or group in group_names:
            raise ValueError("导航分组必须连续且有名称。")
        group_names.add(group)
        if i == 1:
            out.append('<details class="u-directory"><summary>完整目录与资料</summary>')
        out.append(f'<p class="side-title">{escape(group)}</p>')
        for page in rows:
            if not all(isinstance(page.get(k), str) and page[k].strip() for k in
                       ("title", "description", "nav_title", "keywords")):
                raise ValueError(f"页面 {page['id']} 缺少标题、描述或检索词。")
            icon = ""
            if path := page.get("icon_path"):
                icon = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" '
                        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
                        f'<path d="{escape(path, quote=True)}"/></svg>')
            out.append(f'<a href="#{page["id"]}" data-index="{escape(page["keywords"], quote=True)}">'
                       f'{icon}<span>{escape(page["nav_title"])}</span></a>')
    if len(group_names) > 1:
        out.append("</details>")
    return template.replace(PLACEHOLDER, "".join(out).encode("utf-8"))


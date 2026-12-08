#!/usr/bin/env python3
"""Build the marketplace wall from public Telegram posts."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import hashlib
import json
import re
import unicodedata
from urllib.parse import urlsplit
from urllib.request import urlopen

from update_news import ROOT, fetch_telegram

OUT = ROOT / "data" / "wb-wall.json"
WALL_GROUP = "baraholkapvz"
WALL_GROUP_URL = "https://edpvz-telegram-collector.onrender.com/wall/" + WALL_GROUP
CHANNELS = (
    ("learningWBPoint", "Обучение WB Point", "pvz"),
    ("pvzhelp", "Библиотечка ПВЗ", "pvz"),
    ("Podslushano_pvz", "Подслушано ПВЗ", "pvz"),
    ("wb_week", "Подслушано Wildberries", "pvz"),
    ("b_retail", "Беспощадный ритейл", "market"),
    ("mplace", "Marketplace Post", "market"),
    ("bespwb", "Беспощадный WB", "market"),
    ("vsedlyamp", "Кухня Маркетплейсов", "seller"),
    ("SEO_for_WB", "Оракул Маркетплейсов", "seller"),
    ("baraholkapvz", "Барахолка ПВЗ", "ads"),
    ("tovarzaotzi", "Товары за отзывы", "ads"),
)


# Fixed brand scopes also cover posts that do not name their marketplace.
EDITORIAL = {
    "pvzjestka": ("ПВЗ Жесть", "stories", ("wb", "ozon", "market"), "humor"),
    "russian_ecom": ("Я другое заказывал", "stories", ("wb", "ozon", "market", "avito", "megamarket", "magnit", "lamoda", "ali"), "stories"),
    "wb_russia": ("Подслушано Вайлдберриз", "stories", ("wb",), "stories"),
    "pvzcase": ("Случай на ПВЗ", "stories", ("wb", "ozon", "market"), "humor"),
    "wbsmex": ("Смешные отзывы с WB и Ozon", "humor", ("wb", "ozon"), "humor"),
    "apvzozonlearning": ("Ozon Универ ПВЗ", "pvz", ("ozon",), "practice"),
    "ruminblog": ("Упал, поднялся", "stories", ("wb", "ozon", "market"), "pvz"),
    "monopolizator": ("Сергей Иванов про маркетплейсы", "seller", ("wb", "ozon"), "practice"),
    "academyecom": ("Academy‑E", "seller", ("wb", "ozon", "market", "megamarket"), "practice"),
    "magnitmarket_seller": ("Константин Киммериец", "seller", ("magnit",), "practice"),
    "avitolog_gorbachev": ("Александр Горбачёв | Я — Авитолог", "seller", ("avito",), "practice"),
    "Finds_Lamoda": ("Стильные находки на Lamoda", "finds", ("lamoda",), "finds"),
    "aliexpressofficial_channel": ("AliExpress", "finds", ("ali",), "finds"),
}
EDITORIAL_SEEDS = {"ruminblog": 832}
INVITE_SOURCE = {
    "name": "СмехАвито", "category": "humor", "marketplaces": ["avito"],
    "invite": "https://t.me/+Pwcpjn4MmUEwM2Vi",
}
MARKETPLACES = {
    "wb": r"(?<!\w)(?:wb|вб)(?!\w)|wildberries|ва[йи]лдбер",
    "ozon": r"ozon|озон",
    "market": r"яндекс[ .-]*маркет|(?<!\w)ям(?!\w)",
    "avito": r"авито|avito",
    "megamarket": r"мега[ -]?маркет|megamarket",
    "magnit": r"магнит[ -]?маркет|magnit[ -]?market|kazanexpress",
    "lamoda": r"lamoda|ламода",
    "ali": r"aliexpress|алиэкспресс",
}
NEWS = re.compile(
    r"(?im)^\s*(?:[^\w\n]{0,8})(?:новости|дайджест|срочно|анонс|важное обновление)\b"
    r"|(?:поднял[аи]?|повысил[аи]?|снизил[аи]?|меняет|изменил[аи]?|обновил[аи]?)[^.!?\n]{0,22}(?:тариф|комисси|правил)"
    r"|массовый сбой|работа портала ozon learning", re.I,
)
PROMO = re.compile(
    r"(?im)^\s*(?:[^\w\n]{0,8})(?:реклама|розыгрыш|промокод|распродажа)\b"
    r"|\b(?:erid|промокод на скидку|регистрируйтесь на вебинар)\b",
)
PRACTICE = re.compile(
    r"\bкак\b|кейс|разбор|пошагов|чек.?лист|инструкц|ошибок|ошибк|совет|опыт|лайфхак|пример|памятк",
    re.I,
)


def editorial_post(item, channel):
    _, _, scope, mode = EDITORIAL[channel]
    body = item.get("content", "")
    if NEWS.search(body) or PROMO.search(body):
        return None
    if mode == "pvz" and not re.search(r"\bпвз\b|пункт\w* выдачи", body, re.I):
        return None
    if mode == "practice" and not PRACTICE.search(body):
        return None
    if mode == "stories" and not (item.get("images") or item.get("video") or len(body) >= 55):
        return None
    if mode == "finds" and not re.search(
            r"подборк|находк|обзор|образ|сочет|артикул|примерк|купила|заказала|ламод|lamoda|стилист", body, re.I):
        return None
    named = [market for market in scope if re.search(MARKETPLACES[market], body, re.I)]
    item["marketplaces"] = named or list(scope)
    return item


def source_details(channel, name, category):
    scope = EDITORIAL[channel][2] if channel in EDITORIAL else ("wb",)
    return {"channel": channel, "name": name, "category": category, "marketplaces": scope}


def post_key(url):
    match = re.fullmatch(r"https://t\.me/(?:s/)?([\w]+/\d+)/?(?:[?#].*)?", url, re.I)
    return match[1].lower() if match else ""


def fingerprint(text):
    return hashlib.sha256(text.encode()).hexdigest()


def post_keys(item):
    own = post_key(item["url"])
    origin = post_key(item.get("forwarded_url", ""))
    keys = {("telegram", key) for key in (own, origin) if key}
    body = unicodedata.normalize("NFKC", item.get("content", "")).casefold().replace("ё", "е")
    # Normalize presentation while retaining numbers and link destinations.
    body = re.sub(r"[\ufe0e\ufe0f]", "", body)
    body = re.sub(r"\s+", " ", body).strip()
    if len(body) >= 20 or (body and not item.get("images") and not item.get("video")):
        links = [link["url"] for link in item.get("links", []) if link["text"]]
        keys.add(("text", fingerprint(json.dumps([body, links], ensure_ascii=False))))
    for field in ("media", "images"):
        paths = [urlsplit(url).path for url in item.get(field, [])]
        if paths and all(len(path) > 20 for path in paths):
            keys.add((field, fingerprint(json.dumps([body, sorted(paths)]))))
    keys.update(("saved", key) for key in item.get("duplicate_keys", []))
    return {f"{kind}:{key}" if kind != "saved" else key for kind, key in keys}


def deduplicate(items):
    groups = []
    # Prefer playable copies, then the original over a forwarded copy.
    preferred = sorted(items, key=lambda item: (
        not bool(item.get("media") or item.get("videos")),
        not item.get("video"), item.get("category") == "market", bool(item.get("forwarded_url")),
    ))
    for item in preferred:
        keys = post_keys(item)
        matches = [group for group in groups if keys & group[1]]
        if matches:
            winner, merged = matches[0]
            merged.update(keys)
            # A shared post remains visible under every relevant marketplace.
            marketplaces = set(winner.get("marketplaces", ["wb"])) | set(item.get("marketplaces", ["wb"]))
            for match in matches[1:]:
                merged.update(match[1])
                marketplaces.update(match[0].get("marketplaces", ["wb"]))
                groups.remove(match)
            winner["marketplaces"] = sorted(marketplaces)
        else:
            groups.append((item, keys))
    result = []
    for item, keys in groups:
        public_item = {key: value for key, value in item.items() if key != "media"}
        public_item["videos"] = [
            url for url in item.get("media", item.get("videos", []))
            if re.fullmatch(r"https://[a-z0-9.-]+\.(?:telesco\.pe|cdn-telegram\.org)/[^\s]+", url, re.I)
        ]
        public_item["duplicate_keys"] = sorted(keys)
        result.append(public_item)
    return sorted(result, key=lambda item: item["date"], reverse=True)


def fetch_group(source_name, category):
    with urlopen(WALL_GROUP_URL, timeout=100) as response:
        payload = json.loads(response.read(4_000_000))
    if not isinstance(payload, dict) or not isinstance(payload.get("items"), list):
        raise ValueError("Invalid group feed")

    items = []
    for row in payload["items"]:
        if (not isinstance(row, dict) or type(row.get("id")) is not int
                or row["id"] <= 0 or not isinstance(row.get("content"), str)
                or not isinstance(row.get("date"), str)):
            continue
        date = datetime.fromisoformat(row["date"]).astimezone(timezone.utc)
        body = row["content"].strip()
        if not body:
            continue
        items.append({
            "title": body[:180], "content": body, "date": date.isoformat(),
            "channel": WALL_GROUP, "source": source_name, "category": category,
            "url": f"https://t.me/{WALL_GROUP}/{row['id']}",
            "video": row.get("video") is True,
            "images": [],
        })
    return items


def collect(source):
    channel, name, category = source
    try:
        if channel == WALL_GROUP:
            return fetch_group(name, category), None
        items = fetch_telegram(channel, name, wall_category=category)
        if channel not in EDITORIAL:
            return items, None
        items = [post for item in items if (post := editorial_post(item, channel)) is not None]
        if not items and channel in EDITORIAL_SEEDS:
            archived = fetch_telegram(channel, name, wall_category=category, post_id=EDITORIAL_SEEDS[channel])
            items = [post for item in archived if (post := editorial_post(item, channel)) is not None]
        return items, None
    except (OSError, ValueError) as error:
        print(f"@{channel}: {error}")
        return [], channel


def main():
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(days=14)).isoformat()
    editorial_cutoff = (now - timedelta(days=60)).isoformat()

    def recent_enough(item):
        return item.get("archived") or item["date"] >= (editorial_cutoff if item.get("channel") in EDITORIAL else cutoff)

    recent = {post_key(item["url"]): item for item in old.get("items", [])
              if recent_enough(item)}
    errors = []
    channels = CHANNELS + tuple((key, name, category) for key, (name, category, _, _) in EDITORIAL.items())
    with ThreadPoolExecutor(max_workers=8) as pool:
        for items, failed in pool.map(collect, channels):
            if failed:
                errors.append(failed)
            current_items = [item for item in items if recent_enough(item)]
            if items and items[0]["channel"] in EDITORIAL:
                channel = items[0]["channel"]
                for key in [key for key, post in recent.items() if post.get("channel") == channel and post.get("archived")]:
                    del recent[key]
                if not current_items and not any(post.get("channel") == channel for post in recent.values()):
                    current_items = sorted(items, key=lambda item: item["date"], reverse=True)[:3]
                    for item in current_items:
                        item["archived"] = True
            for item in current_items:
                if recent_enough(item):
                    key = post_key(item["url"])
                    previous = recent.get(key, {})
                    if item.get("content") == previous.get("content"):
                        item["duplicate_keys"] = previous.get("duplicate_keys", [])
                    recent[key] = item
    if len(errors) == len(channels):
        raise SystemExit("Все источники стены недоступны. Сохранена прежняя лента.")
    data = {
        "updated": now.isoformat(),
        "items": deduplicate(recent.values()),
        "sources": [source_details(*source) for source in channels] + [INVITE_SOURCE],
        "unavailable": errors,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()

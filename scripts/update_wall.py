#!/usr/bin/env python3
"""Build the Wildberries wall from public Telegram channel previews."""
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
    preferred = sorted(items, key=lambda item: (not item.get("video"), bool(item.get("forwarded_url"))))
    for item in preferred:
        keys = post_keys(item)
        matches = [group for group in groups if keys & group[1]]
        if matches:
            winner, merged = matches[0]
            merged.update(keys)
            for match in matches[1:]:
                merged.update(match[1])
                groups.remove(match)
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
        return fetch_telegram(channel, name, wall_category=category), None
    except (OSError, ValueError) as error:
        print(f"@{channel}: {error}")
        return [], channel


def main():
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(days=14)).isoformat()
    recent = {post_key(item["url"]): item for item in old.get("items", [])
              if item["date"] >= cutoff}
    errors = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for items, failed in pool.map(collect, CHANNELS):
            if failed:
                errors.append(failed)
            for item in items:
                if item["date"] >= cutoff:
                    key = post_key(item["url"])
                    previous = recent.get(key, {})
                    if item.get("content") == previous.get("content"):
                        item["duplicate_keys"] = previous.get("duplicate_keys", [])
                    recent[key] = item
    if len(errors) == len(CHANNELS):
        raise SystemExit("Все источники стены недоступны. Сохранена прежняя лента.")
    data = {
        "updated": now.isoformat(),
        "items": deduplicate(recent.values()),
        "sources": [{"channel": channel, "name": name, "category": category}
                    for channel, name, category in CHANNELS],
        "unavailable": errors,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()

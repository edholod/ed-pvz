"""Extract public pickup point fields from locally supplied Ozon captures."""
import base64
import gzip
import json
import math
import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

PHOTO_PATH = re.compile(r"/s3/pvz/[^?#]+\.(?:jpg|jpeg|png|webp)$", re.I)


def photo_url(value):
    if not isinstance(value, str):
        return None
    url = urlsplit(value)
    if url.scheme == "https" and url.netloc == "ir.ozone.ru" and PHOTO_PATH.fullmatch(url.path):
        return f"https://ir.ozone.ru{url.path}"
    return None


def read_card(response, point_id):
    states = {}
    for key, raw in response.get("widgetStates", {}).items():
        name = key.split("-", 1)[0]
        if name in {"addressEditPickUpDetailFullWeb", "addressEditMap", "photoGallery"}:
            states[name] = json.loads(raw) if isinstance(raw, str) else raw
    card = states.get("addressEditPickUpDetailFullWeb")
    if not card:
        return None
    addresses = card.get("location", {}).get("address", [])
    address = next((entry.get("cell", {}).get("leftBlock", {}).get("common", {})
                    .get("action", {}).get("params", {}).get("addressForCopy")
                    for entry in addresses if entry.get("type") == "cell"), None)
    if not address:
        return None
    pin = states.get("addressEditMap", {}).get("centerPin", {})
    coords = pin.get("coordinates", {})
    header = card.get("header", {})
    title = header.get("title", {}).get("text", "")
    kind = {"Пункт Ozon": "ozon_pickup"}.get(title, "unknown")
    if title.startswith("Отделение Почты России"):
        kind = "russian_post"
    details = {}
    number = card.get("numberPVZ", {}).get("number", {}).get("text", "").removeprefix("№").strip()
    if re.fullmatch(r"[0-9]+(?:-[0-9]+)*", number) and number.replace("-", "") == point_id:
        details["display_id"] = number
    for badge in header.get("badges", []):
        rating = badge.get("text", "").replace(",", ".")
        if "star" in badge.get("leftIcon", "") and re.fullmatch(r"[0-5](?:[.][0-9]+)?", rating) and float(rating) <= 5:
            details["rating"] = float(rating)
    services = []
    for item in card.get("services", []):
        service = item.get("cellWithSubtitle24Icon", {})
        label = service.get("title")
        if label:
            services.append(label)
        if service.get("icon") == "ic_m_clothes_fitting_filled" and label:
            count = re.match(r"[0-9]+", label)
            if count:
                details["fitting_rooms"] = int(count[0])
    if services:
        details["services"] = services
    schedule = []
    for day in card.get("schedule", {}).get("list", []):
        date = day.get("date", {}).get("cell", {}).get("centerBlock", {}).get("subtitle", {}).get("text")
        hours = day.get("time", {}).get("text")
        if date and hours:
            schedule.append({"day": date, "hours": hours})
    if schedule:
        details["dated_schedule"] = schedule
    description = card.get("additional", {}).get("description", {}).get("text")
    if description:
        details["directions"] = description
    photos = [photo_url(photo.get("imageSrc")) for photo in states.get("photoGallery", {}).get("gallery", [])]
    if any(photos):
        details["photos"] = list(dict.fromkeys(filter(None, photos)))
    return {"external_id": point_id, "address": address, "object_type": kind,
            "latitude": coords.get("latitude"), "longitude": coords.get("longitude"),
            "details": details, "source": "ozon_customer_card_capture"}


def listing_points(response):
    states = response.get("widgetStates", {})
    coordinates = {}
    for key, raw in states.items():
        if not key.startswith("addressEditMap-"):
            continue
        widget = json.loads(raw)
        markers = widget.get("markerBundle", {}).get("mapObjectCollection", {}).get("mapObjects", [])
        for marker in markers:
            params = parse_qs(urlsplit(marker.get("actionLink", "")).query)
            point_id = params.get("pp", [""])[0]
            if params.get("pid") == ["5"] and point_id:
                coordinates[point_id] = marker.get("coordinates", {})
    for key, raw in states.items():
        if not key.startswith("pvzList-"):
            continue
        for item in json.loads(raw).get("cells", []):
            cell = item.get("dsCell", {})
            center = cell.get("centerBlock", {})
            path = urlsplit(cell.get("common", {}).get("action", {}).get("link", ""))
            params = parse_qs(path.query)
            point_id = params.get("pp", [""])[0]
            address = center.get("subtitle", {}).get("text")
            if path.path != "/modal/commonDelivery" or params.get("pid") != ["5"] or not address or not re.fullmatch(r"[0-9]{3,15}", point_id):
                continue
            title = center.get("title", {}).get("text", "")
            kind = "unknown"
            details = {}
            display = re.fullmatch(r"Пункт Ozon № ([0-9-]+)", title)
            if display:
                kind = "ozon_pickup"
                if display[1].replace("-", "") == point_id:
                    details["display_id"] = display[1]
            elif title.startswith("Постамат Ozon Box"):
                kind = "ozon_box"
            elif title.startswith("Отделение Почты России"):
                kind = "russian_post"
            elif title.startswith("Постамат"):
                kind = "locker"
            for badge in center.get("badgeList", []):
                label = badge.get("text", "")
                if "star" in badge.get("leftIcon", "") and re.fullmatch(r"[0-5](?:[.,][0-9]+)?", label):
                    rating = float(label.replace(",", "."))
                    if rating <= 5:
                        details["rating"] = rating
                fitting = re.match(r"([0-9]+) примерочн", label)
                if fitting:
                    details["fitting_rooms"] = int(fitting[1])
            coords = coordinates.get(point_id, {})
            yield {"external_id": point_id, "address": address, "object_type": kind,
                   "latitude": coords.get("latitude"), "longitude": coords.get("longitude"),
                   "details": details, "source": "ozon_customer_list_capture"}


def tile_points(path, content):
    from mapbox_vector_tile import decode

    match = re.fullmatch(r"/vtiles/tile/([0-9]+)/([0-9]+)/([0-9]+)/([0-9]+)\.pp\.pbf", path)
    if not match or content.get("encoding") != "base64":
        return
    version, zoom, tile_x, tile_y = map(int, match.groups())
    raw = base64.b64decode(content["text"])
    if raw.startswith(b"\x1f\x8b"):
        raw = gzip.decompress(raw)
    layer = decode(raw, default_options={"y_coord_down": True}).get("o3ppe")
    if not layer:
        return
    scale = layer["extent"]
    for feature in layer["features"]:
        point_id = str(feature["properties"].get("pvz_id", ""))
        geometry = feature["geometry"]
        if geometry["type"] != "Point" or not re.fullmatch(r"[0-9]{3,19}", point_id):
            continue
        x, y = geometry["coordinates"]
        fraction_x, fraction_y = (tile_x + x / scale) / 2**zoom, (tile_y + y / scale) / 2**zoom
        lon = round(fraction_x * 360 - 180, 7)
        lat = round(math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * fraction_y)))), 7)
        if -90 <= lat <= 90 and -180 <= lon <= 180:
            yield {"external_id": point_id, "address": None, "object_type": "unknown",
                   "latitude": lat, "longitude": lon, "details": {"tile_version": str(version)},
                   "source": "ozon_map_tile_capture"}


def read_captures(paths):
    rows = {}
    seen_tiles = set()
    tiles = {}
    listings = {}
    for path in paths:
        for entry in json.loads(Path(path).read_text())["log"]["entries"]:
            url = urlsplit(entry["request"]["url"])
            response = entry["response"]
            if url.hostname in {"ir.ozone.ru", "cdn1.ozone.ru"} and url.path.startswith("/vtiles/tile/") and response["status"] == 200:
                content = response["content"]
                if url.path not in seen_tiles and content.get("encoding") == "base64":
                    seen_tiles.add(url.path)
                    for point in tile_points(url.path, content):
                        tiles.setdefault(point["external_id"], point)
                continue
            if url.hostname != "www.ozon.ru" or url.path != "/api/entrypoint-api.bx/page/json/v2" or response["status"] != 200:
                continue
            payload = json.loads(response["content"].get("text", "{}"))
            for point in listing_points(payload):
                prior = listings.get(point["external_id"])
                if prior:
                    point["details"] = prior["details"] | point["details"]
                    if point["latitude"] is None:
                        point["latitude"], point["longitude"] = prior["latitude"], prior["longitude"]
                listings[point["external_id"]] = point
            nested = urlsplit(parse_qs(url.query).get("url", [""])[0])
            params = parse_qs(nested.query)
            point_id = params.get("pp", [""])[0]
            if nested.path != "/modal/commonDelivery" or params.get("pid") != ["5"] or not re.fullmatch(r"[0-9]{3,19}", point_id):
                continue
            card = read_card(payload, point_id)
            if card:
                previous = rows.get(point_id)
                if previous:
                    card["details"] = previous["details"] | card["details"]
                rows[point_id] = card
    for point_id, card in rows.items():
        if point_id in listings:
            card["details"] = listings[point_id]["details"] | card["details"]
        listings[point_id] = card
    return {"cards": list(listings.values()), "tile_points": list(tiles.values())}


if __name__ == "__main__":
    json.dump(read_captures(sys.argv[1:]), sys.stdout, ensure_ascii=False)

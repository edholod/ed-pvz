"""Extract public customer numbers and coordinates from Ozon map captures."""
import json
import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

KINDS = {
    "ic_m_ozon_logo_filled.png": "ozon_pickup",
    "ic_m_multicolor_postomat_filled.png": "locker",
}


def points(paths):
    rows = {}
    for path in paths:
        for entry in json.loads(Path(path).read_text())["log"]["entries"]:
            url = urlsplit(entry["request"]["url"])
            response = entry["response"]
            if url.hostname != "www.ozon.ru" or url.path != "/api/entrypoint-api.bx/page/json/v2" or response["status"] != 200:
                continue
            payload = json.loads(response["content"].get("text") or "{}")
            for key, raw in payload.get("widgetStates", {}).items():
                if not key.startswith("addressEditMap-"):
                    continue
                widget = json.loads(raw)
                bundle = widget.get("markerBundle") or {}
                for marker in bundle.get("mapObjectCollection", {}).get("mapObjects", []):
                    link = urlsplit(marker.get("actionLink", ""))
                    params = parse_qs(link.query)
                    number = params.get("pp", [""])[0]
                    if link.path != "/modal/commonDelivery" or params.get("pid") != ["5"] or not re.fullmatch(r"[0-9]{3,15}", number):
                        continue
                    coords = marker.get("coordinates", {})
                    lat, lon = coords.get("latitude"), coords.get("longitude")
                    if not (isinstance(lat, (int, float)) and isinstance(lon, (int, float)) and -90 <= lat <= 90 and -180 <= lon <= 180):
                        continue
                    icon = urlsplit(marker.get("image", "")).path.rsplit("/", 1)[-1]
                    kind = KINDS.get(icon, "unknown")
                    details = {}
                    badge = marker.get("additionalContent") or {}
                    rating = str(badge.get("text", "")).replace(",", ".")
                    if "star_filled" in badge.get("icon", "") and re.fullmatch(r"[0-5](?:\.[0-9]+)?", rating) and 0 < float(rating) <= 5:
                        details["rating"] = float(rating)
                    rows[number] = {"external_id": number, "object_type": kind,
                                    "latitude": lat, "longitude": lon, "details": details}
    return sorted(rows.values(), key=lambda row: row["external_id"])


if __name__ == "__main__":
    json.dump(points(sys.argv[1:]), sys.stdout, ensure_ascii=False)

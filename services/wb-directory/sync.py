"""Synchronize the two public WB map exports as one validated snapshot."""
import hashlib
import json
import os
import sys
import tempfile
import time
from collections import Counter
from contextlib import closing
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

import ijson
import psycopg
from psycopg.types.json import Jsonb

CDN = "https://static-basket-01.wbbasket.ru/vol0/data/"
FIELDS = {
    "fittingRooms": "fitting_rooms", "typePoint": "type_point",
    "holidays": "holiday_schedule_raw", "tz": "utc_offset_hours",
    "expressDeliveryLimit": "express_delivery_limit_raw", "currencyNum": "currency_number",
    "radius": "delivery_radius_raw", "status": "source_status",
    "freeCellsTotal": "free_cells_raw",
}
MINIMUM = {"fr": 80000, "frn": 1000}


def download(url, path, limit):
    for attempt in range(3):
        try:
            with closing(urlopen(url, timeout=60)) as response, path.open("wb") as target:
                total = 0
                while chunk := response.read(1024 * 1024):
                    total += len(chunk)
                    if total > limit:
                        raise ValueError("Source exceeded size limit")
                    target.write(chunk)
            return
        except (URLError, TimeoutError) as error:
            if attempt == 2 or isinstance(error, HTTPError) and error.code not in {408, 429, 500, 502, 503, 504}:
                raise
            time.sleep(2 ** (attempt + 1))


def records(path, source, rejected=None):
    prefix = "item" if source == "frn" else "item.items.item"
    country = None
    with path.open("rb") as stream:
        events = ijson.parse(stream, use_float=True)
        if next(events, None) != ("", "start_array", None):
            raise ValueError("Expected a JSON array")
        for key, event, value in events:
            if source == "fr" and (key, event) == ("item", "start_map"):
                country = None
            if (key, event) == ("item.country", "string"):
                country = value
            if (key, event) != (prefix, "start_map"):
                continue
            if source == "fr" and not country:
                raise ValueError("Missing country in main source")
            builder = ijson.ObjectBuilder()
            builder.event(event, value)
            for child_key, child_event, child_value in events:
                builder.event(child_event, child_value)
                if (child_key, child_event) == (prefix, "end_map"):
                    break
            row = builder.value
            wb_id, address = row.get("id"), row.get("address")
            coords = row.get("coordinates")
            reason = None
            if type(wb_id) is not int or wb_id <= 0 or not isinstance(address, str) or not address.strip():
                reason = "invalid_id_or_address"
            elif not isinstance(coords, list) or len(coords) != 2 or any(type(n) not in (int, float) for n in coords):
                reason = "invalid_coordinates"
            elif not -90 <= coords[0] <= 90 or not -180 <= coords[1] <= 180:
                reason = "coordinates_out_of_range"
            if reason:
                if rejected is None:
                    raise ValueError(f"{source}: {reason}")
                rejected[reason] += 1
                if sum(rejected.values()) > 25:
                    raise ValueError(f"{source}: too many invalid rows {dict(rejected)}")
                continue
            lat, lon = coords
            details = {name: row[key] for key, name in FIELDS.items() if row.get(key) is not None}
            if row.get("timeTableV2"):
                try:
                    details["schedule"] = json.loads(row["timeTableV2"])
                except (json.JSONDecodeError, TypeError):
                    details["schedule_raw"] = row["timeTableV2"]
            yield wb_id, country, address, lat, lon, source, details


def stage(cursor, paths, previous):
    counts = {}
    seen = set()
    duplicates = 0
    cursor.execute("""
        create temporary table incoming (
          wb_id bigint primary key, country text, address text not null,
          latitude float8 not null, longitude float8 not null, source text not null,
          details jsonb not null
        ) on commit drop
    """)
    with cursor.copy("copy incoming from stdin") as copy:
        for source, path in paths.items():
            rejected = Counter()
            before = len(seen)
            print(f"Parsing {source}: {path.stat().st_size} bytes", flush=True)
            count = 0
            for wb_id, country, address, lat, lon, _, details in records(path, source, rejected):
                count += 1
                if wb_id in seen:
                    duplicates += 1
                    continue
                seen.add(wb_id)
                copy.write_row((wb_id, country, address, lat, lon, source, Jsonb(details)))
            unique_count = len(seen) - before
            if unique_count < MINIMUM[source]:
                raise ValueError(f"{source}: unexpected reduction to {count} records")
            baseline = previous.get(source, {}).get("baseline", previous.get(source, {}).get("count", 0))
            reduced = unique_count < baseline * 0.9
            if reduced and source != "frn":
                raise ValueError(f"{source}: unexpected reduction to {unique_count} unique records")
            with path.open("rb") as stream:
                counts[source] = {"count": count, "baseline": baseline if reduced else unique_count, "reduced": reduced, "rejected": dict(rejected), "sha256": hashlib.file_digest(stream, "sha256").hexdigest()}
    return counts, len(seen), duplicates


def publish(cursor, protected):
    cursor.execute("""
        insert into public.edpvz_wb_directory_history (wb_id, previous, current_values)
        select d.wb_id, (to_jsonb(d) - array['first_seen_at','last_seen_at']) || jsonb_build_object('details', d.details - array['rating','holiday_schedule_raw']),
               case when i.wb_id is null
                 then ((to_jsonb(d) - array['first_seen_at','last_seen_at']) || jsonb_build_object('details', d.details - array['rating','holiday_schedule_raw']))
                      || jsonb_build_object('missing_since', now())
                 else to_jsonb(i) || jsonb_build_object('missing_since', null, 'details', i.details - array['rating','holiday_schedule_raw'])
               end
        from public.edpvz_wb_directory d left join incoming i using (wb_id)
        where (d.source <> ALL(%s::text[]) and i.wb_id is null and d.missing_since is null)
           or (i.wb_id is not null and
               (d.country,d.address,d.latitude,d.longitude,d.source,d.details - array['rating','holiday_schedule_raw'],d.missing_since)
               is distinct from (i.country,i.address,i.latitude,i.longitude,i.source,i.details - array['rating','holiday_schedule_raw'],null::timestamptz))
    """, (protected,))
    changed = cursor.rowcount
    cursor.execute("select count(*) from incoming i where not exists (select from public.edpvz_wb_directory d where d.wb_id=i.wb_id)")
    added = cursor.fetchone()[0]
    cursor.execute("""
        update public.edpvz_wb_directory d set missing_since = now()
        where d.source <> ALL(%s::text[]) and d.missing_since is null and not exists (select from incoming i where i.wb_id=d.wb_id)
    """, (protected,))
    missing = cursor.rowcount
    cursor.execute("""
        update public.edpvz_wb_directory d set
          country=i.country,address=i.address,latitude=i.latitude,
          longitude=i.longitude,source=i.source,details=i.details,
          last_seen_at=now(),missing_since=null
        from incoming i where d.wb_id=i.wb_id and
          (d.country,d.address,d.latitude,d.longitude,d.source,d.details - 'rating',d.missing_since)
          is distinct from (i.country,i.address,i.latitude,i.longitude,i.source,i.details,null::timestamptz)
    """)
    cursor.execute("""
        insert into public.edpvz_wb_directory
          (wb_id,country,address,latitude,longitude,source,details)
        select i.wb_id,i.country,i.address,i.latitude,i.longitude,i.source,i.details
        from incoming i where not exists (
          select from public.edpvz_wb_directory d where d.wb_id=i.wb_id
        )
    """)
    return {"added": added, "changed": changed - missing, "newly_missing": missing}


def diagnostic(error):
    trace = error.__traceback__
    while trace and trace.tb_next:
        trace = trace.tb_next
    location = f"{trace.tb_frame.f_code.co_name}:{trace.tb_lineno}" if trace else "unknown"
    detail = str(error)[:200] if type(error) is ValueError else ""
    return f"{type(error).__name__} at {location} {detail}".strip()


def synchronize(once_per_day=False):
    with psycopg.connect(os.environ["WB_DIRECTORY_DATABASE_URL"], autocommit=True, connect_timeout=12) as db:
        if not db.execute("select pg_try_advisory_lock(72439, 2036)").fetchone()[0]:
            print("A directory sync is already running")
            return
        if once_per_day and db.execute("""
            select exists (
              select from public.edpvz_wb_directory_runs
              where totals @> '{"automatic": true}'::jsonb and finished_at >= date_trunc('day', now(), 'Europe/Moscow')
            )
        """).fetchone()[0]:
            print("A directory snapshot was already published today", flush=True)
            return
        run_id = db.execute("insert into public.edpvz_wb_directory_runs default values returning id").fetchone()[0]
        try:
            with tempfile.TemporaryDirectory() as working:
                root = Path(working)
                paths = {source: root / f"{source}.json" for source in MINIMUM}
                for source, path in paths.items():
                    print(f"Downloading {source}", flush=True)
                    download(f"{CDN}all-poo-{source}-v12.json", path, 256 * 1024 * 1024)
                hash_path = root / "control.hash"
                try:
                    download(f"{CDN}all-poo-v12.json.hash", hash_path, 4096)
                    control_hash = hash_path.read_text(encoding="ascii").strip()
                    if not control_hash.isascii() or not control_hash.isalnum():
                        control_hash = None
                except (URLError, TimeoutError, ValueError):
                    control_hash = None
                prior = db.execute("""
                    select sources from public.edpvz_wb_directory_runs
                    where totals is not null order by id desc limit 1
                """).fetchone()
                with db.transaction(), db.cursor() as cursor:
                    cursor.execute("set local statement_timeout = '5min'")
                    sources, unique, duplicates = stage(cursor, paths, prior[0] if prior else {})
                    if control_hash:
                        sources["wb_control_hash"] = control_hash
                    cursor.execute("analyze incoming")
                    protected = [key for key in paths if sources[key]["rejected"] or sources[key]["reduced"]]
                    totals = publish(cursor, protected) | {"missing_check_deferred": protected, "unique": unique, "duplicates": duplicates, "automatic": once_per_day}
                    cursor.execute("""
                        update public.edpvz_wb_directory_runs set finished_at=now(), sources=%s, totals=%s where id=%s
                    """, (Jsonb(sources), Jsonb(totals), run_id))
                print(json.dumps(totals))
        except Exception as error:
            db.execute("update public.edpvz_wb_directory_runs set finished_at=now(), error=%s where id=%s",
                       (diagnostic(error), run_id))
            raise


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--inspect":
        root = Path(sys.argv[2])
        seen = set()
        duplicates = 0
        countries = Counter()
        types = Counter()
        for source in MINIMUM:
            for wb_id, country, _, _, _, _, details in records(root / f"{source}.json", source):
                if wb_id in seen:
                    duplicates += 1
                    continue
                seen.add(wb_id)
                countries[country or "unknown"] += 1
                types[details["type_point"]] += 1
        print(json.dumps({"unique": len(seen), "duplicates": duplicates, "countries": countries, "types": types}))
    else:
        synchronize()

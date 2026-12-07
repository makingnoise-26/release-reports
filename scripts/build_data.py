#!/usr/bin/env python3
"""Build a release's data.json from raw Songstats and Notion answers.

Usage: python3 scripts/build_data.py walk-on-by

Reads <release>/config.json and the raw answers in <release>/raw/:
  stats.json      Songstats get_tracks_stats, source all sources, no expansions
  history.json    Songstats get_tracks_historic_stats from release day - 1
  playlists.json  Songstats get_tracks_stats, with_playlists (spotify,apple_music,deezer,amazon)
  radio.json      Songstats get_tracks_stats, source radio, with_stations
  videos.json     Songstats get_tracks_stats, source tiktok,instagram,youtube, with_videos
  dj.json         Songstats get_tracks_stats, source tracklist,beatport,traxsource, with_playlists
  metrics.json    Notion query rows (partner-safe Release Metrics)
  activity.json   Notion query rows (partner-safe Release Activity)
  radio_highlights.json  Key radio plays added by hand ([{date, dj, station, feature, url,
                  listen_from, quote}]). Not touched by the daily update.
  inflyte.json    Club promo feedback copied by hand from the promo company's Inflyte stats page
                  ({captured_at, track, summary, detail: [reviewer, rating, comment, favourite,
                  plays, downloads, pre_saves]}). Not touched by the daily update.
Missing raw files are treated as empty. The benchmark history is read from
benchmarks/<benchmark slug>.json (a Songstats historic answer).
Writes <release>/data.json. Never invents numbers: anything missing is null.
"""
import json
import os
import sys
from datetime import date, datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load(path):
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as f:
        text = f.read().strip()
    if not text:
        return None
    data = json.loads(text)
    # Tool answers are sometimes wrapped as {"result": "<json text>"} or a list of text parts.
    if isinstance(data, dict) and set(data.keys()) == {"result"} and isinstance(data["result"], str):
        data = json.loads(data["result"])
    if isinstance(data, list) and data and isinstance(data[0], dict) and "text" in data[0]:
        data = json.loads(data[0]["text"])
    return data


def ss_stats(answer):
    """Return {source: data} from a Songstats stats answer."""
    if not answer:
        return {}
    resp = answer.get("response", answer)
    out = {}
    for s in resp.get("stats") or []:
        out[s.get("source")] = s.get("data") or {}
    return out


def num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def history_rows(answer, keys):
    by = {}
    for source, data in ss_stats(answer).items():
        k = keys.get(source)
        if not k:
            continue
        for h in data.get("history") or []:
            d = h.get("date")
            if not d:
                continue
            row = by.setdefault(d, {"date": d})
            v = num(h.get(k[0]))
            if v is not None:
                row[k[1]] = v
    return [by[d] for d in sorted(by)]


def days_between(d, start):
    return (date.fromisoformat(d[:10]) - date.fromisoformat(start)).days


def notion_rows(answer):
    if not answer:
        return []
    if isinstance(answer, list):
        return answer
    for key in ("results", "rows", "data"):
        if isinstance(answer.get(key), list):
            return answer[key]
    return []


def main(slug):
    folder = os.path.join(ROOT, slug)
    raw = os.path.join(folder, "raw")
    cfg = load(os.path.join(folder, "config.json"))
    rel = cfg["release_date"]
    bench_cfg = cfg.get("benchmark") or {}

    stats = ss_stats(load(os.path.join(raw, "stats.json")))
    g = lambda src, m: num((stats.get(src) or {}).get(m))

    keys = {"spotify": ("streams_total", "spotify_streams"), "shazam": ("shazams_total", "shazams"),
            "radio": ("radio_plays_total", "radio_plays"), "tiktok": ("views_total", "tiktok_views"),
            "instagram": ("views_total", "instagram_views")}
    hist = history_rows(load(os.path.join(raw, "history.json")), keys)
    bench_hist = []
    if bench_cfg.get("slug"):
        bench_hist = history_rows(load(os.path.join(ROOT, "benchmarks", bench_cfg["slug"] + ".json")), keys)

    def series(rows, start):
        out = []
        for r in rows:
            d = days_between(r["date"], start)
            if d < 0:
                continue
            out.append({"day": d, **{k: r.get(k) for k in ("spotify_streams", "shazams", "radio_plays")}})
        return out

    pace_rows = series(hist, rel)
    bench_rows = series(bench_hist, bench_cfg["release_date"]) if bench_hist else []

    pace = None
    live = [r for r in pace_rows if (r.get("spotify_streams") or 0) > 0 and r["day"] >= 1]
    if live:
        last = live[-1]
        b = [r for r in bench_rows if r["day"] <= last["day"] and r.get("spotify_streams") is not None]
        bv = b[-1]["spotify_streams"] if b else None
        pace = {"day": last["day"], "streams": last["spotify_streams"], "benchmark_streams": bv,
                "vs_pct": round((last["spotify_streams"] - bv) / bv * 100) if bv else None}

    sum_or_none = lambda vals: sum(v for v in vals if v is not None) if any(v is not None for v in vals) else None
    headline = {
        "spotify_streams": g("spotify", "streams_total"),
        "spotify_popularity": g("spotify", "popularity_current"),
        "shazams": g("shazam", "shazams_total"),
        "radio_plays": g("radio", "radio_plays_total"),
        "radio_stations": g("radio", "radio_stations_total"),
        "playlist_reach": g("spotify", "playlist_reach_current"),
        "spotify_playlists_now": g("spotify", "playlists_current"),
        "social_views": sum_or_none([g("tiktok", "views_total"), g("instagram", "views_total"),
                                     g("youtube", "video_views_total"), g("youtube", "short_views_total")]),
        "dj_support": sum_or_none([g("tracklist", "total_support"), g("beatport", "dj_charts_total"),
                                   g("traxsource", "dj_charts_total")]),
    }
    social = {
        "tiktok_views": g("tiktok", "views_total"), "tiktok_videos": g("tiktok", "videos_total"),
        "instagram_views": g("instagram", "views_total"), "instagram_videos": g("instagram", "videos_total"),
        "shorts_views": g("youtube", "short_views_total"), "shorts": g("youtube", "shorts_total"),
        "youtube_views": g("youtube", "video_views_total"), "youtube_videos": g("youtube", "videos_total"),
    }
    names = [("spotify", "Spotify"), ("apple_music", "Apple Music"), ("amazon", "Amazon Music"),
             ("deezer", "Deezer"), ("youtube", "YouTube"), ("tidal", "Tidal"), ("soundcloud", "SoundCloud")]
    platforms = [{"platform": label, "now": g(src, "playlists_current"), "total": g(src, "playlists_total"),
                  "editorial": g(src, "playlists_editorial_total"), "reach": g(src, "playlist_reach_current"),
                  "charts": g(src, "charts_total")} for src, label in names]

    pnames = {"spotify": "Spotify", "apple_music": "Apple Music", "deezer": "Deezer", "amazon": "Amazon Music"}
    playlists = []
    for src, data in ss_stats(load(os.path.join(raw, "playlists.json"))).items():
        for p in data.get("playlists") or []:
            playlists.append({
                "playlist": (p.get("name") or "") + (f" ({p['region']})" if p.get("region") else ""),
                "platform": pnames.get(src, src),
                "curator": p.get("owner_name") or p.get("curator_name") or "",
                "type": p.get("type") or ("Editorial" if src == "amazon" else ""),
                "followers": num(p.get("followers_count")), "top": num(p.get("top_position")),
                "position": num(p.get("current_position")), "added": p.get("added_at"),
                "removed": p.get("removed_at"), "url": p.get("external_url")})
    rank = lambda t: 0 if t == "Editorial" else 1 if t in ("Personalized", "Algorithmic") else 2
    playlists.sort(key=lambda r: (1 if r["removed"] else 0, rank(r["type"]), -(r["followers"] or 0)))

    stations = []
    for _, data in ss_stats(load(os.path.join(raw, "radio.json"))).items():
        for s in data.get("radio_stations") or []:
            stations.append({"station": s.get("name") or "", "country": s.get("country_code") or "",
                             "city": s.get("city_name") or "", "type": s.get("type") or "",
                             "plays": num(s.get("radio_plays_total")), "first": s.get("first_played_at"),
                             "last": s.get("last_played_at"), "url": s.get("external_url")})
    stations.sort(key=lambda r: -(r["plays"] or 0))
    countries = {}
    for s in stations:
        c = countries.setdefault(s["country"] or "Unknown", {"country": s["country"] or "Unknown", "stations": 0, "plays": 0})
        c["stations"] += 1
        c["plays"] += s["plays"] or 0
    countries = sorted(countries.values(), key=lambda r: -r["plays"])

    posts = []
    for src, d in ss_stats(load(os.path.join(raw, "videos.json"))).items():
        if src == "tiktok":
            for v in d.get("videos") or []:
                h = v.get("tiktok_user_handle")
                posts.append({"by": "@" + h if h else (v.get("tiktok_user_name") or ""), "platform": "TikTok",
                              "followers": num(v.get("tiktok_user_followers")), "views": num(v.get("views_total")),
                              "posted": v.get("upload_date"),
                              "url": f"https://www.tiktok.com/@{h}/video/{v.get('tiktok_video_id')}" if h and v.get("tiktok_video_id") else None})
        if src == "instagram":
            for v in d.get("videos") or []:
                h = v.get("instagram_user_handle")
                posts.append({"by": "@" + h if h else (v.get("instagram_user_name") or ""), "platform": "Instagram",
                              "followers": num(v.get("instagram_user_followers")), "views": num(v.get("views_total")),
                              "posted": v.get("upload_date"),
                              "url": f"https://www.instagram.com/p/{v.get('instagram_video_id')}/" if v.get("instagram_video_id") else None})
        if src == "youtube":
            for v in d.get("videos") or []:
                posts.append({"by": v.get("youtube_channel_name") or "", "platform": "YouTube",
                              "followers": num(v.get("youtube_channel_subscribers")), "views": num(v.get("view_count")),
                              "posted": v.get("upload_date"),
                              "url": f"https://www.youtube.com/watch?v={v.get('external_id')}" if v.get("external_id") else None})
            for v in d.get("shorts") or []:
                posts.append({"by": v.get("title") or "YouTube Short", "platform": "YouTube Shorts", "followers": None,
                              "views": num(v.get("view_count")), "posted": v.get("upload_date"),
                              "url": f"https://www.youtube.com/shorts/{v.get('external_id')}" if v.get("external_id") else None})
    for p in posts:
        p["per_follower"] = round(p["views"] / p["followers"], 1) if p["views"] is not None and p["followers"] else None
    posts.sort(key=lambda r: -(r["views"] or 0))

    dj = []
    for src, d in ss_stats(load(os.path.join(raw, "dj.json"))).items():
        for t in d.get("tracklists") or []:
            dj.append({"dj": t.get("artist_name") or "", "name": t.get("tracklist_name") or "",
                       "where": "DJ set (1001Tracklists)", "detail": f"{t['tracklist_views']:,} views" if num(t.get("tracklist_views")) is not None else "",
                       "date": t.get("record_date"), "url": None})
        for c in d.get("dj_charts") or []:
            dj.append({"dj": c.get("owner_name") or "", "name": c.get("name") or "",
                       "where": "Beatport DJ chart" if src == "beatport" else "Traxsource DJ chart",
                       "detail": f"Position {c['position']}" if num(c.get("position")) is not None else "",
                       "date": c.get("release_date"), "url": c.get("external_url")})
    dj.sort(key=lambda r: r["date"] or "", reverse=True)

    metrics = [r for r in notion_rows(load(os.path.join(raw, "metrics.json")))]
    weekly = [{"week": r.get("week"), "metric": r.get("metric"), "platform": r.get("platform"),
               "value": num(r.get("value")) if not isinstance(r.get("value"), str) else (float(r["value"]) if r["value"] else None),
               "source": r.get("source")} for r in metrics if r.get("week")]
    def total(rows):
        vals = [r["value"] for r in rows if r["value"] is not None]
        return (sum(vals), max(r["week"] for r in rows)) if vals else (None, None)
    orch_spotify, orch_spotify_to = total([r for r in weekly if r["metric"] == "Streams" and r["platform"] == "Spotify" and r["source"] == "Orchard Workstation"])
    ss_spotify = headline.get("spotify_streams")
    if orch_spotify is not None and (ss_spotify is None or orch_spotify > ss_spotify):
        headline["spotify_streams"] = orch_spotify
        headline["spotify_streams_source"] = f"The Orchard, to w/e {orch_spotify_to}"
    else:
        headline["spotify_streams_source"] = "Songstats"
    apple_streams, apple_streams_to = total([r for r in weekly if r["metric"] == "Streams" and r["platform"] == "Apple Music"])
    all_streams, all_streams_to = total([r for r in weekly if r["metric"] == "Streams" and r["platform"] == "All platforms"])
    sales = [r for r in weekly if r["metric"] == "Sales"]
    # Store dashboards (e.g. Beatport Greenroom) are entered by hand as Source "Manual" so they show
    # before The Orchard reports. Once The Orchard has any Sales row for a week, it covers every store
    # that week, so hand-entered rows for that week are dropped to avoid counting a sale twice.
    orch_weeks = {r["week"] for r in sales if r["source"] == "Orchard Workstation"}
    sales = [r for r in sales if r["source"] == "Orchard Workstation" or r["week"] not in orch_weeks]
    downloads, downloads_to = total(sales)
    src_names = {"Orchard Workstation": "The Orchard", "Manual": "store dashboards"}
    downloads_sources = sorted({src_names.get(r["source"], r["source"] or "") for r in sales if r["value"] is not None} - {""})
    by_store = {}
    for r in sales:
        if r["value"] is not None and r["platform"] not in (None, "All download stores", "All platforms"):
            by_store[r["platform"]] = by_store.get(r["platform"], 0) + r["value"]
    headline.update({"apple_streams": apple_streams, "apple_streams_to": apple_streams_to, "all_streams": all_streams, "all_streams_to": all_streams_to, "downloads": downloads,
                     "downloads_to": downloads_to, "downloads_sources": downloads_sources,
                     "downloads_by_store": [{"store": k, "value": v} for k, v in sorted(by_store.items(), key=lambda x: -x[1])]})

    activity = [{"date": r.get("date"), "item": r.get("item"), "type": r.get("type"), "who": r.get("outlet"),
                 "detail": r.get("detail"), "link": r.get("link"), "status": r.get("status")}
                for r in notion_rows(load(os.path.join(raw, "activity.json")))]
    activity.sort(key=lambda r: r["date"] or "", reverse=True)

    highlights = sorted(load(os.path.join(raw, "radio_highlights.json")) or [], key=lambda r: r.get("date") or "", reverse=True)

    promo = None
    inf = load(os.path.join(raw, "inflyte.json"))
    if inf:
        detail = sorted(inf.get("detail") or [], key=lambda r: (-(num(r.get("rating")) or 0), (r.get("reviewer") or "").lower()))
        promo = {"source": inf.get("source"), "captured_at": inf.get("captured_at"), "track": inf.get("track"),
                 "summary": inf.get("summary") or {}, "detail": detail}

    data_through = hist[-1]["date"] if hist else None
    out = {
        "release": {**{k: cfg[k] for k in ("title", "artist", "label", "release_date", "meta", "updates")},
                    "artwork": cfg.get("artwork")},
        "benchmark": {"title": bench_cfg.get("title"), "release_date": bench_cfg.get("release_date")} if bench_cfg else None,
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "data_through": data_through,
        "headline": headline, "pace": pace,
        "pace_series": {"release": pace_rows, "benchmark": bench_rows},
        "platforms": platforms, "playlists": playlists, "radio": {"stations": stations, "countries": countries, "highlights": highlights},
        "social": social, "posts": posts, "dj": dj, "weekly": weekly, "activity": activity,
        "promo": promo,
    }
    with open(os.path.join(folder, "data.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f"Wrote {slug}/data.json: {len(playlists)} playlists, {len(stations)} stations, {len(posts)} posts, "
          f"{len(dj)} DJ, {len(weekly)} weekly rows, {len(activity)} log rows, {len(promo['detail']) if promo else 0} promo reactions, data through {data_through}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "walk-on-by")

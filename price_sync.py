import json
import os
import re
from datetime import date, datetime
from typing import Any, Callable, Dict, List, Optional, Tuple

import requests

import db
import scryfall

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")

PRODUCTS_SINGLES_URL = (
    "https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_1.json"
)
PRICE_GUIDE_URL = (
    "https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_1.json"
)

PRODUCTS_CACHE_PATH = os.path.join(DATA_DIR, "products_singles_1.json")
PRICES_CACHE_PATH = os.path.join(DATA_DIR, "price_guide_1.json")

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) CardmarketAssistant/2.0",
    "Accept": "application/json",
}


def _is_cached_today(filepath: str) -> bool:
    """Return True if `filepath` exists, is non-empty, and was modified today."""
    if not os.path.exists(filepath):
        return False
    if os.path.getsize(filepath) < 1024:
        return False
    mtime_date = datetime.fromtimestamp(os.path.getmtime(filepath)).date()
    return mtime_date == date.today()


def download_json_file(
    url: str,
    dest_path: str,
    force: bool = False,
) -> bool:
    """Download a Cardmarket daily JSON file to `dest_path`, reusing today's cache unless `force=True`."""
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    if not force and _is_cached_today(dest_path):
        return False  # Used existing cache

    resp = requests.get(url, headers=HEADERS, stream=True, timeout=90)
    resp.raise_for_status()

    temp_path = f"{dest_path}.tmp"
    with open(temp_path, "wb") as f:
        for chunk in resp.iter_content(chunk_size=1024 * 256):
            if chunk:
                f.write(chunk)
    os.replace(temp_path, dest_path)
    return True


def _safe_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
        return round(f, 2) if f >= 0 else None
    except (ValueError, TypeError):
        return None


def parse_and_merge_cm_files(
    products_path: str = PRODUCTS_CACHE_PATH,
    prices_path: str = PRICES_CACHE_PATH,
) -> List[Tuple[Any, ...]]:
    """
    Parse `products_singles_1.json` and `price_guide_1.json`, merge on `idProduct`,
    and return tuples ready for `db.replace_cm_prices()`.
    """
    with open(products_path, "r", encoding="utf-8") as f:
        prod_raw = json.load(f)

    with open(prices_path, "r", encoding="utf-8") as f:
        price_raw = json.load(f)

    if isinstance(prod_raw, dict):
        products_list = prod_raw.get("products") or prod_raw.get("data") or []
    elif isinstance(prod_raw, list):
        products_list = prod_raw
    else:
        products_list = []

    if isinstance(price_raw, dict):
        prices_list = price_raw.get("priceGuides") or price_raw.get("data") or []
    elif isinstance(price_raw, list):
        prices_list = price_raw
    else:
        prices_list = []

    price_by_id: Dict[int, Dict[str, Any]] = {}
    for p in prices_list:
        raw_id = p.get("idProduct")
        if raw_id is None:
            continue
        try:
            pid = int(raw_id)
        except (ValueError, TypeError):
            continue
        price_by_id[pid] = p

    merged_rows: List[Tuple[Any, ...]] = []
    seen_ids = set()

    for prod in products_list:
        raw_id = prod.get("idProduct")
        if raw_id is None:
            continue
        try:
            pid = int(raw_id)
        except (ValueError, TypeError):
            continue

        seen_ids.add(pid)
        name = (prod.get("name") or "").strip()
        id_expansion = prod.get("idExpansion")
        set_name = str(prod.get("expansionName") or "")

        p_info = price_by_id.get(pid, {})
        low_eur = _safe_float(p_info.get("low"))
        trend_eur = _safe_float(p_info.get("trend"))
        avg7_eur = _safe_float(p_info.get("avg7") if p_info.get("avg7") is not None else p_info.get("avg"))
        foil_low_eur = _safe_float(
            p_info.get("low-foil") if p_info.get("low-foil") is not None else p_info.get("foilLow")
        )
        foil_trend_eur = _safe_float(
            p_info.get("trend-foil")
            if p_info.get("trend-foil") is not None
            else p_info.get("foilTrend")
        )

        merged_rows.append(
            (
                pid,
                name,
                set_name,
                id_expansion,
                low_eur,
                trend_eur,
                avg7_eur,
                foil_low_eur,
                foil_trend_eur,
            )
        )

    # Also include any priceGuide entries that were not in products_singles_1.json
    for pid, p_info in price_by_id.items():
        if pid in seen_ids:
            continue
        merged_rows.append(
            (
                pid,
                f"Product #{pid}",
                "",
                None,
                _safe_float(p_info.get("low")),
                _safe_float(p_info.get("trend")),
                _safe_float(p_info.get("avg7")),
                _safe_float(p_info.get("low-foil")),
                _safe_float(p_info.get("trend-foil")),
            )
        )

    return merged_rows


def _candidate_names_for_card(card_name: str) -> List[str]:
    """Generate normalized Cardmarket name candidates for split, DFC, and standard cards."""
    clean = (card_name or "").strip()
    if not clean:
        return []
    candidates = [clean]
    if "//" in clean:
        # Cardmarket often stores split cards with " / " or only the front face name
        slash_single = re.sub(r"\s*//\s*", " / ", clean)
        slash_double = re.sub(r"\s*//\s*", " // ", clean)
        front_face = clean.split("//")[0].strip()
        for c in (slash_single, slash_double, front_face):
            if c and c not in candidates:
                candidates.append(c)
    return candidates


def match_inventory_to_cm_prices(
    use_scryfall_bridge: bool = True,
    db_path: str = db.DB_PATH,
) -> Dict[str, int]:
    """
    Match inventory rows to `cm_prices.cardmarket_id`.
    1. Runs Scryfall batch enrichment first (maps exact printing -> `cardmarket_id` + `image_url`).
    2. For any remaining unmatched cards (or cards whose Scryfall `cardmarket_id` isn't in `cm_prices`),
       falls back to matching against `cm_prices.name`.
    """
    if use_scryfall_bridge:
        scryfall.enrich_inventory_via_scryfall(db_path=db_path)

    with db.get_connection(db_path) as conn:
        unmatched_rows = conn.execute(
            """
            SELECT i.id, i.card_name, i.set_code, i.collector_number, i.cardmarket_id
            FROM inventory i
            LEFT JOIN cm_prices p ON i.cardmarket_id = p.cardmarket_id
            WHERE i.cardmarket_id IS NULL OR p.cardmarket_id IS NULL
            """
        ).fetchall()

        matched_by_name = 0
        still_unmatched = 0

        for r in unmatched_rows:
            inv_id = int(r["id"])
            c_name = r["card_name"]
            candidates = _candidate_names_for_card(c_name)
            found_cm_id: Optional[int] = None

            # 1. Exact case-insensitive match on candidate names
            for cand in candidates:
                match = conn.execute(
                    """
                    SELECT cardmarket_id
                    FROM cm_prices
                    WHERE LOWER(name) = LOWER(?)
                    ORDER BY COALESCE(trend_eur, foil_trend_eur, 0) > 0 DESC,
                             COALESCE(trend_eur, foil_trend_eur, 999999) ASC
                    LIMIT 1
                    """,
                    (cand,),
                ).fetchone()
                if match:
                    found_cm_id = int(match["cardmarket_id"])
                    break

            # 2. Variant suffix match: e.g. "Card Name (V.1)"
            if found_cm_id is None:
                for cand in candidates:
                    match = conn.execute(
                        """
                        SELECT cardmarket_id
                        FROM cm_prices
                        WHERE LOWER(name) LIKE LOWER(?)
                        ORDER BY COALESCE(trend_eur, foil_trend_eur, 0) > 0 DESC,
                                 COALESCE(trend_eur, foil_trend_eur, 999999) ASC
                        LIMIT 1
                        """,
                        (f"{cand} (V.%",),
                    ).fetchone()
                    if match:
                        found_cm_id = int(match["cardmarket_id"])
                        break

            if found_cm_id is not None:
                conn.execute(
                    """
                    UPDATE inventory
                    SET cardmarket_id = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (found_cm_id, inv_id),
                )
                matched_by_name += 1
            else:
                still_unmatched += 1

        total_inv = conn.execute("SELECT COUNT(*) AS cnt FROM inventory").fetchone()["cnt"]
        total_matched = conn.execute(
            """
            SELECT COUNT(*) AS cnt
            FROM inventory i
            INNER JOIN cm_prices p ON i.cardmarket_id = p.cardmarket_id
            """
        ).fetchone()["cnt"]

    return {
        "total_inventory": total_inv,
        "total_matched": total_matched,
        "matched_by_name_fallback": matched_by_name,
        "unmatched": total_inv - total_matched,
    }


def sync_cardmarket_prices(
    force_download: bool = False,
    progress_callback: Optional[Callable[[str, float], None]] = None,
    db_path: str = db.DB_PATH,
) -> Dict[str, Any]:
    """
    End-to-end daily Cardmarket price sync:
    1. Downloads (or loads today's cached) `products_singles_1.json` and `price_guide_1.json` in `./data/`.
    2. Merges on `idProduct` and overwrites `cm_prices`.
    3. Auto-matches `inventory.cardmarket_id` via Scryfall + local Cardmarket product name matcher.
    """
    db.init_db(db_path)

    if progress_callback:
        progress_callback("Downloading Cardmarket MTG Singles Catalog JSON...", 0.15)
    dl_products = download_json_file(
        PRODUCTS_SINGLES_URL, PRODUCTS_CACHE_PATH, force=force_download
    )

    if progress_callback:
        progress_callback("Downloading Cardmarket Daily Price Guide JSON...", 0.45)
    dl_prices = download_json_file(
        PRICE_GUIDE_URL, PRICES_CACHE_PATH, force=force_download
    )

    if progress_callback:
        progress_callback("Merging product catalog with price guide...", 0.70)
    merged_rows = parse_and_merge_cm_files(PRODUCTS_CACHE_PATH, PRICES_CACHE_PATH)

    if progress_callback:
        progress_callback(f"Writing {len(merged_rows):,} products to SQLite cm_prices...", 0.85)
    catalog_count = db.replace_cm_prices(merged_rows, db_path=db_path)

    if progress_callback:
        progress_callback("Matching inventory cards to Cardmarket products...", 0.95)
    match_stats = match_inventory_to_cm_prices(use_scryfall_bridge=True, db_path=db_path)

    if progress_callback:
        progress_callback("Cardmarket price sync complete!", 1.0)

    return {
        "downloaded_fresh": dl_products or dl_prices,
        "catalog_count": catalog_count,
        **match_stats,
    }

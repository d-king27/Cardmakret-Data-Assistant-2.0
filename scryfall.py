import time
from typing import Any, Dict, List, Optional

import requests

import db

SCRYFALL_API_BASE = "https://api.scryfall.com"
HEADERS = {
    "User-Agent": "CardmarketAssistant/2.0 (Local-MTG-Inventory-App)",
    "Accept": "application/json",
}


def extract_image_url(card_data: Dict[str, Any], size: str = "normal") -> Optional[str]:
    """Extract card artwork URL from Scryfall card JSON, including double-faced cards."""
    image_uris = card_data.get("image_uris")
    if isinstance(image_uris, dict):
        return image_uris.get(size) or image_uris.get("normal") or image_uris.get("small")

    card_faces = card_data.get("card_faces")
    if isinstance(card_faces, list) and card_faces:
        first_face_uris = card_faces[0].get("image_uris")
        if isinstance(first_face_uris, dict):
            return (
                first_face_uris.get(size)
                or first_face_uris.get("normal")
                or first_face_uris.get("small")
            )
    return None


def _format_printing(card: Dict[str, Any]) -> Dict[str, Any]:
    name = card.get("name") or "Unknown"
    set_code = (card.get("set") or "").upper()
    set_name = card.get("set_name") or ""
    collector_number = str(card.get("collector_number") or "")
    rarity = (card.get("rarity") or "").lower()
    prices = card.get("prices") or {}
    finishes = card.get("finishes") or ["nonfoil"]

    return {
        "card_name": name,
        "set_code": set_code,
        "set_name": set_name,
        "collector_number": collector_number,
        "rarity": rarity,
        "scryfall_id": card.get("id"),
        "cardmarket_id": card.get("cardmarket_id"),
        "image_url": extract_image_url(card, "normal"),
        "image_small_url": extract_image_url(card, "small"),
        "scryfall_eur": float(prices["eur"]) if prices.get("eur") else None,
        "scryfall_eur_foil": float(prices["eur_foil"]) if prices.get("eur_foil") else None,
        "released_at": card.get("released_at") or "",
        "finishes": finishes,
        "display_label": f"{name} — {set_name} ({set_code} #{collector_number}) [{rarity.capitalize()}]",
    }


def search_printings(
    query: str,
    set_code: Optional[str] = None,
    collector_number: Optional[str] = None,
    limit: int = 35,
) -> List[Dict[str, Any]]:
    """
    Query Scryfall `/cards/search` for all printings matching `query` (and optional `set_code` / `collector_number`).
    Returns a list of normalized printing dicts ready for the Streamlit visual card picker.
    """
    q_parts: List[str] = []
    if query and query.strip():
        q_parts.append(query.strip())
    if set_code and set_code.strip():
        q_parts.append(f"set:{set_code.strip().lower()}")
    if collector_number and str(collector_number).strip():
        q_parts.append(f"cn:{str(collector_number).strip()}")

    if not q_parts:
        return []

    full_query = " ".join(q_parts)
    try:
        resp = requests.get(
            f"{SCRYFALL_API_BASE}/cards/search",
            params={
                "q": full_query,
                "unique": "prints",
                "order": "released",
                "dir": "desc",
            },
            headers=HEADERS,
            timeout=10,
        )
        if resp.status_code != 200:
            return []

        payload = resp.json()
        cards = payload.get("data") or []
        return [_format_printing(c) for c in cards[:limit]]
    except requests.RequestException:
        return []


def autocomplete_card_names(partial_name: str) -> List[str]:
    """Return up to 20 card name suggestions from Scryfall's `/cards/autocomplete` endpoint."""
    q = (partial_name or "").strip()
    if len(q) < 2:
        return []
    try:
        resp = requests.get(
            f"{SCRYFALL_API_BASE}/cards/autocomplete",
            params={"q": q},
            headers=HEADERS,
            timeout=6,
        )
        if resp.status_code == 200:
            return resp.json().get("data") or []
    except requests.RequestException:
        pass
    return []


def enrich_inventory_via_scryfall(db_path: str = db.DB_PATH) -> Dict[str, int]:
    """
    Batch-enrich inventory cards missing `cardmarket_id` or `image_url` using Scryfall's
    `/cards/collection` endpoint (up to 75 identifiers per POST request).
    """
    with db.get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, card_name, set_code, collector_number, scryfall_id, cardmarket_id, image_url
            FROM inventory
            WHERE cardmarket_id IS NULL OR image_url IS NULL OR image_url = ''
            """
        ).fetchall()

    if not rows:
        return {"checked": 0, "enriched": 0}

    checked = len(rows)
    enriched = 0

    # Group rows into batches of 70 (Scryfall collection limit is 75)
    batch_size = 70
    for start in range(0, len(rows), batch_size):
        batch = rows[start : start + batch_size]
        identifiers: List[Dict[str, Any]] = []
        row_lookup_by_sf_id: Dict[str, List[int]] = {}
        row_lookup_by_set_cn: Dict[str, List[int]] = {}
        row_lookup_by_name: Dict[str, List[int]] = {}

        for r in batch:
            inv_id = int(r["id"])
            sf_id = (r["scryfall_id"] or "").strip().lower()
            set_code = (r["set_code"] or "").strip().lower()
            cn = str(r["collector_number"] or "").strip().lower()
            c_name = (r["card_name"] or "").strip()

            if sf_id and len(sf_id) == 36:
                identifiers.append({"id": sf_id})
                row_lookup_by_sf_id.setdefault(sf_id, []).append(inv_id)
            elif set_code and cn:
                identifiers.append({"set": set_code, "collector_number": cn})
                row_lookup_by_set_cn.setdefault(f"{set_code}:{cn}", []).append(inv_id)
            elif c_name:
                front_name = c_name.split("//")[0].strip() if "//" in c_name else c_name
                identifiers.append({"name": front_name})
                row_lookup_by_name.setdefault(c_name.lower(), []).append(inv_id)
                row_lookup_by_name.setdefault(front_name.lower(), []).append(inv_id)

        if not identifiers:
            continue

        try:
            resp = requests.post(
                f"{SCRYFALL_API_BASE}/cards/collection",
                json={"identifiers": identifiers},
                headers=HEADERS,
                timeout=15,
            )
            if resp.status_code != 200:
                continue

            found_cards = resp.json().get("data") or []
            for card in found_cards:
                sf_id_found = (card.get("id") or "").lower()
                set_found = (card.get("set") or "").lower()
                cn_found = str(card.get("collector_number") or "").lower()
                name_found = (card.get("name") or "").lower()
                front_found = name_found.split("//")[0].strip()

                matched_inv_ids: List[int] = []
                if sf_id_found in row_lookup_by_sf_id:
                    matched_inv_ids.extend(row_lookup_by_sf_id[sf_id_found])
                if f"{set_found}:{cn_found}" in row_lookup_by_set_cn:
                    matched_inv_ids.extend(row_lookup_by_set_cn[f"{set_found}:{cn_found}"])
                if not matched_inv_ids and name_found in row_lookup_by_name:
                    matched_inv_ids.extend(row_lookup_by_name[name_found])
                if not matched_inv_ids and front_found in row_lookup_by_name:
                    matched_inv_ids.extend(row_lookup_by_name[front_found])

                if not matched_inv_ids:
                    continue

                cm_id = card.get("cardmarket_id")
                img_url = extract_image_url(card, "normal")
                set_name = card.get("set_name") or ""
                rarity = (card.get("rarity") or "").lower()

                for inv_id in set(matched_inv_ids):
                    db.update_card_enrichment(
                        inventory_id=inv_id,
                        cardmarket_id=cm_id,
                        image_url=img_url,
                        scryfall_id=sf_id_found,
                        set_name=set_name,
                        rarity=rarity,
                        db_path=db_path,
                    )
                    enriched += 1

            if start + batch_size < len(rows):
                time.sleep(0.1)
        except requests.RequestException:
            continue

    return {"checked": checked, "enriched": enriched}

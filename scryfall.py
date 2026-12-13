import time
from typing import Any, Dict, List, Optional

import requests

import db

SCRYFALL_API_BASE = "https://api.scryfall.com"
HEADERS = {
    "User-Agent": "CardmarketAssistant/2.0 (Local-MTG-Inventory-App)",
    "Accept": "application/json",
}

# Known fallback gameplay metadata for sample/preview cards in case Scryfall is offline or set is unreleased
KNOWN_CARD_FALLBACKS: Dict[str, Dict[str, Any]] = {
    "anthem of champions": {
        "type_line": "Enchantment",
        "color_identity": "G,W",
        "mana_cost": "{G}{W}",
        "cmc": 2.0,
        "oracle_text": "Creatures you control get +1/+1.",
    },
    "jan jansen, chaos crafter": {
        "type_line": "Legendary Creature — Gnome Artificer",
        "color_identity": "B,R,W",
        "mana_cost": "{R}{W}{B}",
        "cmc": 3.0,
        "oracle_text": "Haste. {T}, Sacrifice an artifact Creature: Create two Treasure tokens. {T}, Sacrifice a noncreature artifact: Create two 1/1 colorless Construct artifact creature tokens.",
    },
    "ragost, deft gastronaut": {
        "type_line": "Legendary Creature — Alien Artificer",
        "color_identity": "B,G,R",
        "mana_cost": "{1}{B}{R}{G}",
        "cmc": 4.0,
        "oracle_text": "Whenever you sacrifice a Food or Treasure token, put a +1/+1 counter on target creature you control and draw a card if it's your turn.",
    },
    "plumecreed mentor": {
        "type_line": "Creature — Bird Scout",
        "color_identity": "U,W",
        "mana_cost": "{1}{W}{U}",
        "cmc": 3.0,
        "oracle_text": "Flying. Whenever Plumecreed Mentor or another creature you control without flying enters, put a +1/+1 counter on target creature you control without flying.",
    },
    "tolsimir, friend to wolves": {
        "type_line": "Legendary Creature — Elf Scout",
        "color_identity": "G,W",
        "mana_cost": "{2}{G}{G}{W}",
        "cmc": 5.0,
        "oracle_text": "When Tolsimir, Friend to Wolves enters, create Voja, Friend to Elves, a legendary 3/3 green and white Wolf creature token. Whenever a Wolf enters under your control, you gain 3 life and that creature fights up to one target creature you don't control.",
    },
    "forge boss": {
        "type_line": "Creature — Human Warrior",
        "color_identity": "B,R",
        "mana_cost": "{2}{B}{R}",
        "cmc": 4.0,
        "oracle_text": "Whenever you sacrifice one or more other creatures, Forge Boss deals 2 damage to each opponent. This ability triggers only once each turn.",
    },
    "embalmed ascendant": {
        "type_line": "Creature — Zombie Cleric",
        "color_identity": "B,W",
        "mana_cost": "{1}{W}{B}",
        "cmc": 3.0,
        "oracle_text": "Whenever another creature or Vehicle you control dies, each opponent loses 1 life and you gain 1 life.",
    },
    "humiliate": {
        "type_line": "Sorcery",
        "color_identity": "B,W",
        "mana_cost": "{W}{B}",
        "cmc": 2.0,
        "oracle_text": "Target opponent reveals their hand. You choose a nonland card from it. That player discards that card. Put a +1/+1 counter on a creature you control.",
    },
    "fracture": {
        "type_line": "Instant",
        "color_identity": "B,W",
        "mana_cost": "{W}{B}",
        "cmc": 2.0,
        "oracle_text": "Destroy target artifact, enchantment, or planeswalker.",
    },
    "hussar patrol": {
        "type_line": "Creature — Human Knight",
        "color_identity": "U,W",
        "mana_cost": "{2}{W}{U}",
        "cmc": 4.0,
        "oracle_text": "Flash, Vigilance.",
    },
    "lightning helix": {
        "type_line": "Instant",
        "color_identity": "R,W",
        "mana_cost": "{R}{W}",
        "cmc": 2.0,
        "oracle_text": "Lightning Helix deals 3 damage to any target and you gain 3 life.",
    },
    "rhizome lurcher": {
        "type_line": "Creature — Fungus Zombie",
        "color_identity": "B,G",
        "mana_cost": "{2}{B}{G}",
        "cmc": 4.0,
        "oracle_text": "Undergrowth — Rhizome Lurcher enters with a number of +1/+1 counters on it equal to the number of creature cards in your graveyard.",
    },
    "zahur, glory's past": {
        "type_line": "Legendary Creature — Zombie Cat Warrior",
        "color_identity": "B,W",
        "mana_cost": "{W}{B}",
        "cmc": 2.0,
        "oracle_text": "Whenever another nontoken creature you control dies, create a tapped 2/2 white Zombie creature token. Sacrifice another creature: Surveil 1.",
    },
    "tam, observant sequencer // deep sight": {
        "type_line": "Legendary Creature — Human Wizard // Instant — Adventure",
        "color_identity": "G,U",
        "mana_cost": "{1}{G}{U}",
        "cmc": 3.0,
        "oracle_text": "Whenever you cast an instant or sorcery spell, put a +1/+1 counter on Tam, Observant Sequencer. // Deep Sight: Look at the top three cards of your library. Put one into your hand and the rest on the bottom.",
    },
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


def extract_gameplay_fields(card_data: Dict[str, Any]) -> Dict[str, Any]:
    """Extract type_line, color_identity, mana_cost, cmc, oracle_text, and is_legendary_creature."""
    type_line = card_data.get("type_line") or ""
    mana_cost = card_data.get("mana_cost") or ""
    oracle_text = card_data.get("oracle_text") or ""

    card_faces = card_data.get("card_faces")
    if isinstance(card_faces, list) and card_faces:
        if not type_line:
            type_line = " // ".join(f.get("type_line", "") for f in card_faces if f.get("type_line"))
        if not mana_cost:
            mana_cost = card_faces[0].get("mana_cost") or ""
        if not oracle_text:
            oracle_text = "\n//\n".join(
                f.get("oracle_text", "") for f in card_faces if f.get("oracle_text")
            )

    raw_ci = card_data.get("color_identity") or []
    color_identity = ",".join(sorted(str(c).upper() for c in raw_ci if c))
    try:
        cmc = float(card_data.get("cmc") or 0.0)
    except (ValueError, TypeError):
        cmc = 0.0

    return {
        "type_line": type_line,
        "color_identity": color_identity,
        "mana_cost": mana_cost,
        "cmc": cmc,
        "oracle_text": oracle_text,
        "is_legendary_creature": db.compute_is_legendary_creature(type_line, oracle_text),
    }


def _format_printing(card: Dict[str, Any]) -> Dict[str, Any]:
    name = card.get("name") or "Unknown"
    set_code = (card.get("set") or "").upper()
    set_name = card.get("set_name") or ""
    collector_number = str(card.get("collector_number") or "")
    rarity = (card.get("rarity") or "").lower()
    prices = card.get("prices") or {}
    finishes = card.get("finishes") or ["nonfoil"]
    gp = extract_gameplay_fields(card)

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
        **gp,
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
    Returns a list of normalized printing dicts ready for the visual card picker.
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


def apply_local_metadata_fallback(db_path: str = db.DB_PATH) -> int:
    """
    Fill in known gameplay metadata (type_line, color_identity, oracle_text, is_legendary_creature)
    for any inventory cards still missing `type_line` (e.g. preview sets or offline mode).
    """
    updated = 0
    with db.get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT id, card_name, type_line FROM inventory WHERE type_line IS NULL OR type_line = ''"
        ).fetchall()
        for r in rows:
            key = (r["card_name"] or "").strip().lower()
            fb = KNOWN_CARD_FALLBACKS.get(key)
            if fb:
                db.update_card_enrichment(
                    inventory_id=int(r["id"]),
                    type_line=fb["type_line"],
                    color_identity=fb["color_identity"],
                    mana_cost=fb["mana_cost"],
                    cmc=fb["cmc"],
                    oracle_text=fb["oracle_text"],
                    db_path=db_path,
                )
                updated += 1
    return updated


def enrich_inventory_via_scryfall(db_path: str = db.DB_PATH) -> Dict[str, int]:
    """
    Batch-enrich inventory cards missing `cardmarket_id`, `image_url`, or `type_line` using Scryfall's
    `/cards/collection` endpoint (up to 75 identifiers per POST request), with local metadata fallback.
    """
    with db.get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, card_name, set_code, collector_number, scryfall_id,
                   cardmarket_id, image_url, type_line
            FROM inventory
            WHERE cardmarket_id IS NULL
               OR image_url IS NULL OR image_url = ''
               OR type_line IS NULL OR type_line = ''
            """
        ).fetchall()

    if not rows:
        return {"checked": 0, "enriched": 0}

    checked = len(rows)
    enriched = 0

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
                gp = extract_gameplay_fields(card)

                for inv_id in set(matched_inv_ids):
                    db.update_card_enrichment(
                        inventory_id=inv_id,
                        cardmarket_id=cm_id,
                        image_url=img_url,
                        scryfall_id=sf_id_found,
                        set_name=set_name,
                        rarity=rarity,
                        type_line=gp["type_line"],
                        color_identity=gp["color_identity"],
                        mana_cost=gp["mana_cost"],
                        cmc=gp["cmc"],
                        oracle_text=gp["oracle_text"],
                        db_path=db_path,
                    )
                    enriched += 1

            if start + batch_size < len(rows):
                time.sleep(0.1)
        except requests.RequestException:
            continue

    fb_updated = apply_local_metadata_fallback(db_path=db_path)
    return {"checked": checked, "enriched": enriched + fb_updated}

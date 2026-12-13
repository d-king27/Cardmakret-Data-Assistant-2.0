import json
import os
import re
from typing import Any, Dict, List, Optional, Set

import requests

import db
import price_sync
import scryfall

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ENV_PATH = os.path.join(BASE_DIR, ".env")

PROVIDER_MODELS: Dict[str, List[Dict[str, str]]] = {
    "synthetic": [
        {
            "id": "synthetic-commander-v1",
            "label": "Synthetic Synergy Engine (No API Key Required)",
        }
    ],
    "anthropic": [
        {"id": "claude-sonnet-4-5", "label": "Claude Sonnet 4.5 (Recommended)"},
        {"id": "claude-3-7-sonnet-latest", "label": "Claude 3.7 Sonnet"},
        {"id": "claude-3-5-sonnet-latest", "label": "Claude 3.5 Sonnet"},
        {"id": "claude-3-5-haiku-latest", "label": "Claude 3.5 Haiku (Fast / Low Cost)"},
    ],
    "gemini": [
        {"id": "gemini-2.5-pro", "label": "Gemini 2.5 Pro"},
        {"id": "gemini-2.5-flash", "label": "Gemini 2.5 Flash (Fast)"},
    ],
    "openai": [
        {"id": "gpt-4o", "label": "GPT-4o"},
        {"id": "o3-mini", "label": "o3-mini"},
        {"id": "gpt-4o-mini", "label": "GPT-4o mini"},
    ],
}

AI_CONFIG_PATH = os.path.join(BASE_DIR, "ai_config.json")

ENV_KEY_NAMES = {
    "anthropic": "ANTHROPIC_API_KEY",
    "google": "GEMINI_API_KEY",
    "gemini": "GEMINI_API_KEY",
    "openai": "OPENAI_API_KEY",
}

ENV_MODEL_NAMES = {
    "anthropic": "ANTHROPIC_MODEL",
    "google": "GEMINI_MODEL",
    "gemini": "GEMINI_MODEL",
    "openai": "OPENAI_MODEL",
}


def load_ai_config() -> Dict[str, Any]:
    """Load model and provider configuration from `ai_config.json`."""
    if os.path.exists(AI_CONFIG_PATH):
        try:
            with open(AI_CONFIG_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {
        "default_provider": "anthropic",
        "use_synthetic_fallback_when_no_key": True,
        "providers": {
            "anthropic": {"model": "claude-sonnet-4-5", "env_key": "ANTHROPIC_API_KEY"},
            "google": {"model": "gemini-2.5-flash", "env_key": "GEMINI_API_KEY"},
            "openai": {"model": "gpt-4o", "env_key": "OPENAI_API_KEY"},
        },
    }


def resolve_model_for_provider(provider: str) -> str:
    """Resolve the model name for `provider` ('anthropic', 'google', 'openai') from `.env` or `ai_config.json`."""
    load_local_env()
    norm_prov = "google" if provider == "gemini" else provider
    env_model_var = ENV_MODEL_NAMES.get(norm_prov, "")
    if env_model_var and os.environ.get(env_model_var):
        return os.environ[env_model_var].strip()

    cfg = load_ai_config()
    prov_cfg = (cfg.get("providers") or {}).get(norm_prov) or {}
    return prov_cfg.get("model") or "claude-sonnet-4-5"

COLOR_TO_BASIC_LAND = {
    "W": "Plains",
    "U": "Island",
    "B": "Swamp",
    "R": "Mountain",
    "G": "Forest",
}


def load_local_env() -> Dict[str, str]:
    """Read key-value pairs from `.env` in the repo root and merge with os.environ."""
    values: Dict[str, str] = {}
    if os.path.exists(ENV_PATH):
        with open(ENV_PATH, "r", encoding="utf-8") as f:
            for line in f:
                s = line.strip()
                if not s or s.startswith("#") or "=" not in s:
                    continue
                k, v = s.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                values[k] = v
                if v and not os.environ.get(k):
                    os.environ[k] = v
    return values


def get_api_key(provider: str) -> str:
    load_local_env()
    env_var = ENV_KEY_NAMES.get(provider, "")
    if not env_var:
        return ""
    return (os.environ.get(env_var) or "").strip()


def mask_key(raw_key: str) -> str:
    if not raw_key:
        return ""
    if len(raw_key) <= 8:
        return "****"
    return f"{raw_key[:6]}...{raw_key[-4:]}"


def get_ai_providers_status() -> Dict[str, Any]:
    """Return available providers, their models, and masked key status for the UI."""
    load_local_env()
    status: Dict[str, Any] = {}
    for prov, models in PROVIDER_MODELS.items():
        if prov == "synthetic":
            status[prov] = {
                "configured": True,
                "masked_key": "Built-in Local Engine",
                "models": models,
            }
        else:
            k = get_api_key(prov)
            status[prov] = {
                "configured": bool(k),
                "masked_key": mask_key(k) if k else "",
                "models": models,
            }
    return status


def save_api_keys_to_env(keys_update: Dict[str, str]) -> Dict[str, Any]:
    """Save updated API keys into the local gitignored `.env` file."""
    existing = load_local_env()
    for prov, env_name in ENV_KEY_NAMES.items():
        if prov in keys_update and keys_update[prov] is not None:
            clean_val = keys_update[prov].strip()
            existing[env_name] = clean_val
            os.environ[env_name] = clean_val

    lines = [
        "# Local AI Provider API Keys (Gitignored)",
        f"ANTHROPIC_API_KEY={existing.get('ANTHROPIC_API_KEY', '')}",
        f"GEMINI_API_KEY={existing.get('GEMINI_API_KEY', '')}",
        f"OPENAI_API_KEY={existing.get('OPENAI_API_KEY', '')}",
        "",
    ]
    with open(ENV_PATH, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    return get_ai_providers_status()


def parse_color_set(ci_str: str) -> Set[str]:
    if not ci_str:
        return set()
    return {c.strip().upper() for c in ci_str.replace(" ", "").split(",") if c.strip()}


def is_color_identity_legal(card_ci: str, commander_ci: str) -> bool:
    """Return True if a card's color identity is a subset of the Commander's color identity."""
    card_colors = parse_color_set(card_ci)
    cmd_colors = parse_color_set(commander_ci)
    return card_colors.issubset(cmd_colors)


def _classify_card_role_and_reason(
    card: Dict[str, Any],
    commander_name: str,
    commander_text: str,
    theme_notes: str,
) -> Dict[str, str]:
    """Heuristic classifier used by the Synthetic AI mode to assign roles and custom synergy reasons."""
    tl = (card.get("type_line") or "").lower()
    ot = (card.get("oracle_text") or "").lower()
    cmd_ot = (commander_text or "").lower()
    theme_l = (theme_notes or "").lower()

    if "land" in tl:
        return {
            "role": "Land",
            "reason": f"Fixes colors and provides mana consistency for {commander_name}'s color identity.",
        }

    if any(
        kw in ot
        for kw in (
            "add {",
            "add one mana",
            "search your library for a basic land",
            "treasure token",
        )
    ) and ("artifact" in tl or "creature" in tl or "sorcery" in tl):
        if "treasure" in ot and ("artifact" in cmd_ot or "treasure" in cmd_ot or "sacrifice" in cmd_ot):
            return {
                "role": "Ramp",
                "reason": f"Generates Treasure / mana while directly fueling {commander_name}'s artifact & sacrifice triggers.",
            }
        return {
            "role": "Ramp",
            "reason": f"Accelerates your mana curve so {commander_name} and key threats deploy a turn earlier.",
        }

    if any(
        kw in ot
        for kw in (
            "destroy target",
            "exile target",
            "deals 3 damage to any target",
            "fights up to one target",
            "target opponent reveals their hand",
        )
    ):
        return {
            "role": "Removal",
            "reason": f"High-efficiency interaction to answer opposing threats while protecting {commander_name}'s board plan.",
        }

    if any(kw in ot for kw in ("destroy all", "exile all", "all creatures get -")):
        return {
            "role": "Board Wipe",
            "reason": "Resets wide boards when opponents pull ahead on creature presence.",
        }

    if any(kw in ot for kw in ("draw a card", "draw two cards", "draw cards", "look at the top")):
        return {
            "role": "Card Draw",
            "reason": f"Keeps your hand stocked with gas and triggers alongside {commander_name}'s engine.",
        }

    # Check direct mechanical overlap with the commander
    overlap_reasons = []
    if ("sacrifice" in cmd_ot or "dies" in cmd_ot) and (
        "sacrifice" in ot or "dies" in ot or "token" in ot
    ):
        overlap_reasons.append(
            f"Directly synergizes with {commander_name}'s sacrifice/death trigger loop for repeatable value."
        )
    if ("artifact" in cmd_ot or "treasure" in cmd_ot) and (
        "artifact" in tl or "artifact" in ot or "treasure" in ot
    ):
        overlap_reasons.append(
            f"Provides artifact fodder and payoff for {commander_name}'s artificer abilities."
        )
    if ("+1/+1 counter" in cmd_ot or " get +1/+1" in ot or "+1/+1 counter" in ot) and (
        "creature" in tl or "enchantment" in tl
    ):
        overlap_reasons.append(
            f"Scales your creature board and compounds combat pressure with {commander_name}."
        )
    if "wolf" in cmd_ot and ("wolf" in tl or "wolf" in ot or "creatures you control get" in ot):
        overlap_reasons.append(
            f"Buffs your Wolf/creature tokens and amplifies {commander_name}'s enter-the-battlefield fight value."
        )
    if theme_l and any(w in ot or w in tl for w in theme_l.split() if len(w) > 3):
        overlap_reasons.append(
            f"Matches your requested '{theme_notes}' theme direction."
        )

    if overlap_reasons:
        return {"role": "Synergy", "reason": overlap_reasons[0]}

    return {
        "role": "Synergy",
        "reason": f"Color-legal curve filler from your Core Backlog that supports {commander_name}'s board presence.",
    }


def _compute_suggested_basic_lands(commander_ci: str, nonland_count: int) -> Dict[str, int]:
    """Recommend a balanced basic land package to reach a playable deck ratio."""
    colors = sorted(parse_color_set(commander_ci))
    target_lands = max(12, min(36, 37))
    if not colors:
        return {"Wastes": target_lands}

    per_color = target_lands // len(colors)
    remainder = target_lands % len(colors)
    lands: Dict[str, int] = {}
    for idx, c in enumerate(colors):
        land_name = COLOR_TO_BASIC_LAND.get(c, "Wastes")
        lands[land_name] = per_color + (1 if idx < remainder else 0)
    return lands


def generate_synthetic_deck(
    commander: Dict[str, Any],
    eligible_pool: List[Dict[str, Any]],
    theme_notes: str = "",
) -> Dict[str, Any]:
    """
    Generate a realistic, synergy-scored Commander deck draft from `eligible_pool`
    without making an external LLM API call.
    """
    cmd_name = commander.get("card_name") or "Commander"
    cmd_ci = commander.get("color_identity") or ""
    cmd_text = commander.get("oracle_text") or ""

    recommended: List[Dict[str, Any]] = []

    # If the commander itself is in inventory, include it first as Role='Commander'
    if commander.get("id"):
        recommended.append(
            {
                "inventory_id": int(commander["id"]),
                "quantity": 1,
                "role": "Commander",
                "reason": f"Lead Commander ({cmd_ci or 'Colorless'}) anchoring the deck's strategy.",
                "included": True,
            }
        )

    for card in eligible_pool:
        if commander.get("id") and int(card["id"]) == int(commander["id"]):
            continue
        classification = _classify_card_role_and_reason(
            card=card,
            commander_name=cmd_name,
            commander_text=cmd_text,
            theme_notes=theme_notes,
        )
        # In Commander, only 1 copy of each non-basic-land card is legal
        tl = (card.get("type_line") or "").lower()
        is_basic = "basic" in tl and "land" in tl
        rec_qty = int(card.get("quantity") or 1) if is_basic else 1

        recommended.append(
            {
                "inventory_id": int(card["id"]),
                "quantity": rec_qty,
                "role": classification["role"],
                "reason": classification["reason"],
                "included": True,
            }
        )

    suggested_lands = _compute_suggested_basic_lands(cmd_ci, len(recommended))
    colors_label = cmd_ci if cmd_ci else "Colorless"
    theme_suffix = f" ({theme_notes.strip()})" if theme_notes.strip() else ""

    summary = (
        f"Assembled from your Core Backlog around **{cmd_name}** (Color Identity: `{colors_label}`). "
        f"Found **{len(recommended)}** color-legal cards in your collection matching {cmd_name}'s colors and mechanics. "
        f"Cards have been categorized into Synergy, Ramp, Card Draw, and Removal roles. "
        f"Review the checkboxes below, toggle any cards you want to keep in your backlog, and click "
        f"**Commit & Export to In Decks** when ready."
    )

    return {
        "deck_name": f"{cmd_name}{theme_suffix}",
        "strategy_summary": summary,
        "recommended_cards": recommended,
        "suggested_lands": suggested_lands,
    }


def _build_llm_prompt(
    commander: Dict[str, Any],
    eligible_pool: List[Dict[str, Any]],
    theme_notes: str,
) -> str:
    cmd_line = (
        f"Commander: {commander.get('card_name')} | Color Identity: {commander.get('color_identity') or 'C'} | "
        f"Cost: {commander.get('mana_cost')} | Type: {commander.get('type_line')} | "
        f"Text: {commander.get('oracle_text')}"
    )
    pool_lines = []
    for c in eligible_pool[:180]:
        pool_lines.append(
            f"- ID:{c['id']} | {c['card_name']} | Cost:{c.get('mana_cost')} | "
            f"Type:{c.get('type_line')} | Qty:{c.get('quantity', 1)} | "
            f"Text:{(c.get('oracle_text') or '')[:140]}"
        )

    return f"""You are an expert Magic: The Gathering Commander (EDH) deck builder.
Build the best possible Commander deck using ONLY the user's available collection pool listed below.
 follow Commander singleton rules (quantity=1 for non-basic cards).

{cmd_line}
User Theme / Direction: {theme_notes or 'Best overall synergy and curve from available cards'}

Available Color-Legal Cards in User's Backlog:
{chr(10).join(pool_lines)}

Return ONLY valid JSON matching this exact schema:
{{
  "deck_name": "Creative deck title",
  "strategy_summary": "2-3 sentence summary of the deck's gameplan and synergies from this pool",
  "recommended_cards": [
    {{
      "inventory_id": 123,
      "quantity": 1,
      "role": "Commander | Synergy | Ramp | Card Draw | Removal | Board Wipe | Protection | Finisher | Land",
      "reason": "Concise 1-sentence reason why this card fits the commander"
    }}
  ],
  "suggested_lands": {{
    "Plains": 10,
    "Swamp": 12
  }}
}}"""


def _extract_json_object(raw_text: str) -> Dict[str, Any]:
    text = raw_text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        text = text[start : end + 1]
    return json.loads(text)


def _call_anthropic(model: str, prompt: str, api_key: str) -> Dict[str, Any]:
    resp = requests.post(
        "https://api.anthropic.com/v1/messages",
        headers={
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        json={
            "model": model,
            "max_tokens": 4096,
            "temperature": 0.3,
            "messages": [{"role": "user", "content": prompt}],
        },
        timeout=60,
    )
    resp.raise_for_status()
    content_blocks = resp.json().get("content") or []
    text = "".join(b.get("text", "") for b in content_blocks if b.get("type") == "text")
    return _extract_json_object(text)


def _call_gemini(model: str, prompt: str, api_key: str) -> Dict[str, Any]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    resp = requests.post(
        url,
        headers={"content-type": "application/json"},
        json={
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "temperature": 0.3,
                "responseMimeType": "application/json",
            },
        },
        timeout=60,
    )
    resp.raise_for_status()
    candidates = resp.json().get("candidates") or []
    text = candidates[0]["content"]["parts"][0]["text"]
    return _extract_json_object(text)


def _call_openai(model: str, prompt: str, api_key: str) -> Dict[str, Any]:
    resp = requests.post(
        "https://api.openai.com/v1/chat/completions",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json={
            "model": model,
            "messages": [{"role": "user", "content": prompt}],
            "response_format": {"type": "json_object"},
        },
        timeout=60,
    )
    resp.raise_for_status()
    text = resp.json()["choices"][0]["message"]["content"]
    return _extract_json_object(text)


def build_commander_deck_draft(
    commander_inventory_id: Optional[int] = None,
    commander_custom: Optional[Dict[str, Any]] = None,
    provider: str = "synthetic",
    model: str = "synthetic-commander-v1",
    theme_notes: str = "",
    include_listed_cards: bool = False,
    db_path: str = db.DB_PATH,
) -> Dict[str, Any]:
    """
    Assemble a Commander deck draft from available inventory cards around a chosen Commander,
    save it as a `'draft'` deck in `decks` + `deck_draft_cards`, and return the full draft detail.
    Automatically falls back to the Synthetic Synergy Engine if no API key is configured.
    """
    # Ensure gameplay metadata is populated
    scryfall.apply_local_metadata_fallback(db_path=db_path)

    all_inventory = db.get_inventory_with_prices(db_path=db_path)
    inv_by_id = {int(i["id"]): i for i in all_inventory}

    commander: Optional[Dict[str, Any]] = None
    if commander_inventory_id and int(commander_inventory_id) in inv_by_id:
        commander = inv_by_id[int(commander_inventory_id)]
    elif commander_custom:
        commander = commander_custom

    if not commander:
        raise ValueError("Please select a valid Commander to build around.")

    cmd_ci = commander.get("color_identity") or ""

    # Filter available card pool by category and Commander color identity legality
    allowed_categories = {"backlog", "listed"} if include_listed_cards else {"backlog"}
    eligible_pool: List[Dict[str, Any]] = []
    for item in all_inventory:
        if commander.get("id") and int(item["id"]) == int(commander["id"]):
            eligible_pool.append(item)
            continue
        if item.get("category") not in allowed_categories:
            continue
        if is_color_identity_legal(item.get("color_identity") or "", cmd_ci):
            eligible_pool.append(item)

    norm_prov = "google" if provider == "gemini" else provider
    api_key = get_api_key(norm_prov)
    configured_model = model if (model and model != "auto") else resolve_model_for_provider(norm_prov)
    used_provider = norm_prov
    used_model = configured_model

    if norm_prov == "synthetic" or not api_key:
        used_provider = f"{norm_prov} (synthetic)"
        used_model = configured_model
        ai_result = generate_synthetic_deck(
            commander=commander,
            eligible_pool=eligible_pool,
            theme_notes=theme_notes,
        )
    else:
        prompt = _build_llm_prompt(commander, eligible_pool, theme_notes)
        if norm_prov == "anthropic":
            ai_result = _call_anthropic(configured_model, prompt, api_key)
        elif norm_prov == "google":
            ai_result = _call_gemini(configured_model, prompt, api_key)
        elif norm_prov == "openai":
            ai_result = _call_openai(configured_model, prompt, api_key)
        else:
            ai_result = generate_synthetic_deck(commander, eligible_pool, theme_notes)

    # Validate returned inventory_ids against actual inventory
    valid_recs: List[Dict[str, Any]] = []
    seen_inv_ids: Set[int] = set()

    if commander.get("id"):
        cmd_inv_id = int(commander["id"])
        seen_inv_ids.add(cmd_inv_id)
        valid_recs.append(
            {
                "inventory_id": cmd_inv_id,
                "quantity": 1,
                "role": "Commander",
                "reason": f"Commander ({cmd_ci or 'Colorless'}) leading the deck.",
                "included": True,
            }
        )

    for rec in ai_result.get("recommended_cards") or []:
        try:
            inv_id = int(rec.get("inventory_id"))
        except (ValueError, TypeError):
            continue
        if inv_id not in inv_by_id or inv_id in seen_inv_ids:
            continue
        seen_inv_ids.add(inv_id)
        avail_qty = int(inv_by_id[inv_id].get("quantity") or 1)
        req_qty = min(max(1, int(rec.get("quantity") or 1)), avail_qty)
        valid_recs.append(
            {
                "inventory_id": inv_id,
                "quantity": req_qty,
                "role": rec.get("role") or "Synergy",
                "reason": rec.get("reason") or "",
                "included": True,
            }
        )

    deck_id = db.create_deck_record(
        name=ai_result.get("deck_name") or f"{commander.get('card_name')} Commander",
        commander_name=commander.get("card_name") or "",
        commander_inventory_id=int(commander["id"]) if commander.get("id") else None,
        commander_scryfall_id=commander.get("scryfall_id"),
        commander_image_url=commander.get("image_url"),
        color_identity=cmd_ci,
        theme_notes=theme_notes,
        status="draft",
        ai_provider=used_provider,
        ai_model=used_model,
        ai_summary=ai_result.get("strategy_summary") or "",
        suggested_lands=ai_result.get("suggested_lands") or {},
        draft_cards=valid_recs,
        db_path=db_path,
    )

    return db.get_deck_detail(deck_id, db_path=db_path)


SYNTHETIC_COMMANDER_STAPLES: List[Dict[str, Any]] = [
    {
        "card_name": "Sol Ring",
        "set_code": "C21",
        "set_name": "Commander 2021",
        "collector_number": "263",
        "rarity": "uncommon",
        "type_line": "Artifact",
        "color_identity": "",
        "mana_cost": "{1}",
        "cmc": 1.0,
        "oracle_text": "{T}: Add {C}{C}.",
    },
    {
        "card_name": "Arcane Signet",
        "set_code": "CLB",
        "set_name": "Commander Legends: Battle for Baldur's Gate",
        "collector_number": "298",
        "rarity": "common",
        "type_line": "Artifact",
        "color_identity": "",
        "mana_cost": "{2}",
        "cmc": 2.0,
        "oracle_text": "{T}: Add one mana of any color in your commander's color identity.",
    },
    {
        "card_name": "Command Tower",
        "set_code": "CLB",
        "set_name": "Commander Legends: Battle for Baldur's Gate",
        "collector_number": "351",
        "rarity": "common",
        "type_line": "Land",
        "color_identity": "",
        "mana_cost": "",
        "cmc": 0.0,
        "oracle_text": "{T}: Add one mana of any color in your commander's color identity.",
    },
    {
        "card_name": "Skullclamp",
        "set_code": "C20",
        "set_name": "Commander 2020",
        "collector_number": "251",
        "rarity": "uncommon",
        "type_line": "Artifact — Equipment",
        "color_identity": "",
        "mana_cost": "{1}",
        "cmc": 1.0,
        "oracle_text": "Equipped creature gets +1/-1. Whenever equipped creature dies, draw two cards. Equip {1}.",
    },
    {
        "card_name": "Swords to Plowshares",
        "set_code": "CMR",
        "set_name": "Commander Legends",
        "collector_number": "387",
        "rarity": "uncommon",
        "type_line": "Instant",
        "color_identity": "W",
        "mana_cost": "{W}",
        "cmc": 1.0,
        "oracle_text": "Exile target creature. Its controller gains life equal to its power.",
    },
    {
        "card_name": "Deadly Dispute",
        "set_code": "CLB",
        "set_name": "Commander Legends: Battle for Baldur's Gate",
        "collector_number": "124",
        "rarity": "common",
        "type_line": "Instant",
        "color_identity": "B",
        "mana_cost": "{1}{B}",
        "cmc": 2.0,
        "oracle_text": "As an additional cost to cast this spell, sacrifice an artifact or creature. Draw two cards and create a Treasure token.",
    },
    {
        "card_name": "Mayhem Devil",
        "set_code": "WAR",
        "set_name": "War of the Spark",
        "collector_number": "204",
        "rarity": "uncommon",
        "type_line": "Creature — Devil",
        "color_identity": "B,R",
        "mana_cost": "{1}{B}{R}",
        "cmc": 3.0,
        "oracle_text": "Whenever a player sacrifices a permanent, Mayhem Devil deals 1 damage to any target.",
    },
    {
        "card_name": "Zulaport Cutthroat",
        "set_code": "BFZ",
        "set_name": "Battle for Zendikar",
        "collector_number": "126",
        "rarity": "uncommon",
        "type_line": "Creature — Human Rogue Ally",
        "color_identity": "B",
        "mana_cost": "{1}{B}",
        "cmc": 2.0,
        "oracle_text": "Whenever Zulaport Cutthroat or another creature you control dies, each opponent loses 1 life and you gain 1 life.",
    },
    {
        "card_name": "Marionette Apprentice",
        "set_code": "MH3",
        "set_name": "Modern Horizons 3",
        "collector_number": "100",
        "rarity": "uncommon",
        "type_line": "Creature — Human Artificer",
        "color_identity": "B",
        "mana_cost": "{1}{B}",
        "cmc": 2.0,
        "oracle_text": "Fabricate 1. Whenever another creature or artifact you control is put into a graveyard from the battlefield, each opponent loses 1 life.",
    },
    {
        "card_name": "Ichor Wellspring",
        "set_code": "2XM",
        "set_name": "Double Masters",
        "collector_number": "261",
        "rarity": "common",
        "type_line": "Artifact",
        "color_identity": "",
        "mana_cost": "{2}",
        "cmc": 2.0,
        "oracle_text": "When Ichor Wellspring enters or is put into a graveyard from the battlefield, draw a card.",
    },
    {
        "card_name": "Smothering Tithe",
        "set_code": "RNA",
        "set_name": "Ravnica Allegiance",
        "collector_number": "22",
        "rarity": "rare",
        "type_line": "Enchantment",
        "color_identity": "W",
        "mana_cost": "{3}{W}",
        "cmc": 4.0,
        "oracle_text": "Whenever an opponent draws a card, that player may pay {2}. If the player doesn't, you create a Treasure token.",
    },
    {
        "card_name": "Cultivate",
        "set_code": "M21",
        "set_name": "Core Set 2021",
        "collector_number": "177",
        "rarity": "common",
        "type_line": "Sorcery",
        "color_identity": "G",
        "mana_cost": "{2}{G}",
        "cmc": 3.0,
        "oracle_text": "Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.",
    },
    {
        "card_name": "Beast Whisperer",
        "set_code": "GRN",
        "set_name": "Guilds of Ravnica",
        "collector_number": "123",
        "rarity": "rare",
        "type_line": "Creature — Elf Druid",
        "color_identity": "G",
        "mana_cost": "{2}{G}{G}",
        "cmc": 4.0,
        "oracle_text": "Whenever you cast a creature spell, draw a card.",
    },
    {
        "card_name": "Nighthowler",
        "set_code": "THS",
        "set_name": "Theros",
        "collector_number": "98",
        "rarity": "rare",
        "type_line": "Enchantment Creature — Horror",
        "color_identity": "B",
        "mana_cost": "{1}{B}{B}",
        "cmc": 3.0,
        "oracle_text": "Bestow {2}{B}{B}. Nighthowler and enchanted creature each get +X/+X, where X is the number of creature cards in all graveyards.",
    },
    {
        "card_name": "Master of the Wild Hunt",
        "set_code": "A25",
        "set_name": "Masters 25",
        "collector_number": "181",
        "rarity": "mythic",
        "type_line": "Creature — Human Shaman",
        "color_identity": "G",
        "mana_cost": "{2}{G}{G}",
        "cmc": 4.0,
        "oracle_text": "At the beginning of your upkeep, create a 2/2 green Wolf creature token. {T}: Tap all untapped Wolf creatures you control. Each Wolf tapped this way deals damage equal to its power to target creature.",
    },
]


def seed_synthetic_commander_cards(db_path: str = db.DB_PATH) -> Dict[str, int]:
    """
    Seed 15 synthetic Commander staples & synergy cards into Core Backlog
    so the user can test building a rich multi-role Commander deck immediately.
    """
    inserted = 0
    updated = 0
    for c in SYNTHETIC_COMMANDER_STAPLES:
        _, action = db.upsert_card(
            card_name=c["card_name"],
            set_code=c["set_code"],
            set_name=c["set_name"],
            collector_number=c["collector_number"],
            rarity=c["rarity"],
            condition="NM",
            language="EN",
            is_foil=False,
            quantity=1,
            category="backlog",
            type_line=c["type_line"],
            color_identity=c["color_identity"],
            mana_cost=c["mana_cost"],
            cmc=c["cmc"],
            oracle_text=c["oracle_text"],
            additive_quantity=False,
            db_path=db_path,
        )
        if action == "inserted":
            inserted += 1
        else:
            updated += 1

    scryfall.enrich_inventory_via_scryfall(db_path=db_path)
    price_sync.match_inventory_to_cm_prices(use_scryfall_bridge=False, db_path=db_path)
    return {"total_seeded": len(SYNTHETIC_COMMANDER_STAPLES), "inserted": inserted, "updated": updated}

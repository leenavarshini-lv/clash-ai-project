"""Configurable Clash Royale card database and fuzzy/alias matcher."""

from __future__ import annotations

from difflib import SequenceMatcher
import re
from typing import Dict, List, Optional, Set, Tuple

from .models import CardDefinition, CardType

CARD_MATCH_STOPWORDS: Set[str] = {
    "drop",
    "deploy",
    "place",
    "put",
    "play",
    "spawn",
    "send",
    "summon",
    "cycle",
    "defend",
    "counter",
    "cast",
    "throw",
    "launch",
    "use",
    "the",
    "a",
    "an",
    "in",
    "on",
    "at",
    "to",
    "near",
    "behind",
    "by",
    "around",
    "over",
    "left",
    "right",
    "bridge",
    "center",
    "middle",
    "mid",
    "lane",
    "side",
    "tower",
    "king",
    "princess",
    "friendly",
    "enemy",
    "opponent",
    "front",
    "back",
    "please",
    "now",
}

DEFAULT_CARDS: List[CardDefinition] = [
    CardDefinition(
        name="Valkyrie",
        cost=4,
        card_type=CardType.TROOP,
        aliases=["valk", "valkyri", "valkyrie", "val", "valkery", "walkyrie", "valkary"],
        description="360-degree splash melee fighter",
    ),
    CardDefinition(
        name="Fireball",
        cost=4,
        card_type=CardType.SPELL,
        anywhere_deploy=True,
        aliases=["fire ball", "fb", "fire", "firebal", "fireballs"],
        description="High-damage area spell",
    ),
    CardDefinition(
        name="Knight",
        cost=3,
        card_type=CardType.TROOP,
        aliases=["night", "nite", "kight", "knights"],
        description="Tough melee mini-tank",
    ),
    CardDefinition(
        name="Archers",
        cost=3,
        card_type=CardType.TROOP,
        aliases=["archer", "arch", "arcs", "archers"],
        description="Two ranged attackers",
    ),
    CardDefinition(
        name="Zap",
        cost=2,
        card_type=CardType.SPELL,
        anywhere_deploy=True,
        aliases=["zapper", "stun", "zab"],
        description="Instant stun spell",
    ),
    CardDefinition(
        name="Hog Rider",
        cost=4,
        card_type=CardType.TROOP,
        aliases=["hog", "hogrider", "pig"],
        description="Fast tower-targeting runner",
    ),
    CardDefinition(
        name="Musketeer",
        cost=4,
        card_type=CardType.TROOP,
        aliases=["musket", "musky", "musk"],
        description="Single-target long-range sharpshooter",
    ),
    CardDefinition(
        name="Mini P.E.K.K.A",
        cost=4,
        card_type=CardType.TROOP,
        aliases=["mini pekka", "minipekka", "pekka mini", "pancakes"],
        description="High-damage melee unit",
    ),
    CardDefinition(
        name="P.E.K.K.A",
        cost=7,
        card_type=CardType.TROOP,
        aliases=["pekka", "peka", "big pekka"],
        description="Heavy armored tank killer",
    ),
    CardDefinition(
        name="Giant",
        cost=5,
        card_type=CardType.TROOP,
        aliases=["gaint", "big guy"],
        description="Slow building-targeting tank",
    ),
    CardDefinition(
        name="Arrows",
        cost=3,
        card_type=CardType.SPELL,
        anywhere_deploy=True,
        aliases=["arrow", "arow"],
        description="Wide-radius swarm clear spell",
    ),
    CardDefinition(
        name="The Log",
        cost=2,
        card_type=CardType.SPELL,
        anywhere_deploy=True,
        aliases=["log", "the log"],
        description="Rolling knockback spell castable anywhere",
    ),
    CardDefinition(
        name="Skeletons",
        cost=1,
        card_type=CardType.TROOP,
        aliases=["skellies", "larry", "skeleton", "skelly"],
        description="1-elixir cycle swarm",
    ),
    CardDefinition(
        name="Ice Spirit",
        cost=1,
        card_type=CardType.TROOP,
        aliases=["ice", "spirit", "icespirit"],
        description="1-elixir freeze cycle card",
    ),
    CardDefinition(
        name="Goblin Barrel",
        cost=3,
        card_type=CardType.SPELL,
        anywhere_deploy=True,
        aliases=["barrel", "goblin barrel", "gobby barrel"],
        description="Anywhere-deploy goblin spell",
    ),
    CardDefinition(
        name="Miner",
        cost=3,
        card_type=CardType.TROOP,
        anywhere_deploy=True,
        aliases=["minor", "dig", "miner"],
        description="Anywhere-deploy tunnel troop",
    ),
    CardDefinition(
        name="Baby Dragon",
        cost=4,
        card_type=CardType.TROOP,
        aliases=["baby d", "dragon", "babydragon"],
        description="Flying splash attacker",
    ),
    CardDefinition(
        name="Wizard",
        cost=5,
        card_type=CardType.TROOP,
        aliases=["wiz", "wizzard"],
        description="High-damage splash mage",
    ),
    CardDefinition(
        name="Witch",
        cost=5,
        card_type=CardType.TROOP,
        aliases=["which", "witch"],
        description="Skeleton-spawning ranged unit",
    ),
    CardDefinition(
        name="Cannon",
        cost=3,
        card_type=CardType.BUILDING,
        aliases=["canon", "cannon"],
        description="Defensive building",
    ),
    CardDefinition(
        name="Tesla",
        cost=4,
        card_type=CardType.BUILDING,
        aliases=["tesla tower", "tesla"],
        description="Hidden defensive building",
    ),
    CardDefinition(
        name="Mega Knight",
        cost=7,
        card_type=CardType.TROOP,
        aliases=["mk", "mega", "megaknight"],
        description="Heavy spawn-damage tank",
    ),
    CardDefinition(
        name="Electro Wizard",
        cost=4,
        card_type=CardType.TROOP,
        aliases=["ewiz", "e-wiz", "electro", "electrowizard"],
        description="Zap-spawning stun mage",
    ),
    CardDefinition(
        name="Poison",
        cost=4,
        card_type=CardType.SPELL,
        anywhere_deploy=True,
        aliases=["poison spell", "toxic"],
        description="Damage-over-time area spell",
    ),
    CardDefinition(
        name="Balloon",
        cost=5,
        card_type=CardType.TROOP,
        aliases=["loon", "baloon"],
        description="Flying building destroyer",
    ),
]


class CardDatabase:
    """Manages card definitions, costs, and fuzzy + custom-alias lookup."""

    def __init__(self, custom_aliases: Optional[Dict[str, str]] = None) -> None:
        self._cards: Dict[str, CardDefinition] = {c.name: c for c in DEFAULT_CARDS}
        self._custom_aliases: Dict[str, str] = {}
        if custom_aliases:
            for k, v in custom_aliases.items():
                self.set_alias(k, v)

    def list_cards(self) -> List[CardDefinition]:
        return list(self._cards.values())

    def get(self, name: str) -> Optional[CardDefinition]:
        if name in self._cards:
            return self._cards[name]
        lowered = name.strip().lower()
        for card in self._cards.values():
            if card.name.lower() == lowered:
                return card
        return None

    def set_alias(self, alias: str, target_card: str) -> bool:
        card = self.get(target_card)
        if not card:
            return False
        cleaned = alias.strip().lower()
        if not cleaned:
            return False
        self._custom_aliases[cleaned] = card.name
        return True

    def remove_alias(self, alias: str) -> bool:
        return self._custom_aliases.pop(alias.strip().lower(), None) is not None

    def get_aliases(self) -> Dict[str, str]:
        return dict(self._custom_aliases)

    def match_card(
        self, query: str, preferred_cards: Optional[List[str]] = None
    ) -> Tuple[Optional[CardDefinition], float, str]:
        """Match a spoken or typed card phrase against known cards and aliases."""
        no_punct = re.sub(r"[^a-zA-Z0-9\s]", " ", query.lower())
        cleaned = " ".join(no_punct.split())
        if not cleaned:
            return None, 0.0, ""

        preferred_set = {c.lower() for c in (preferred_cards or [])}

        # 1. Custom user alias exact match
        if cleaned in self._custom_aliases:
            target = self._cards[self._custom_aliases[cleaned]]
            return target, 0.98, cleaned

        # 2. Exact card name match (also ignoring dots like PEKKA vs P.E.K.K.A)
        for card in self._cards.values():
            norm_card = re.sub(r"[^a-zA-Z0-9\s]", "", card.name.lower())
            if card.name.lower() == cleaned or norm_card == cleaned:
                return card, 0.99, cleaned

        # 3. Built-in alias exact match
        for card in self._cards.values():
            if cleaned in [re.sub(r"[^a-zA-Z0-9\s]", " ", a.lower()).strip() for a in card.aliases]:
                return card, 0.94, cleaned

        # 4. Substring phrase scan (longest phrase first)
        candidates: List[Tuple[str, CardDefinition, float]] = []
        for alias, target_name in self._custom_aliases.items():
            candidates.append((alias, self._cards[target_name], 0.95))
        for card in self._cards.values():
            candidates.append((card.name.lower(), card, 0.96))
            norm_card = re.sub(r"[^a-zA-Z0-9\s]", "", card.name.lower())
            if norm_card != card.name.lower():
                candidates.append((norm_card, card, 0.95))
            for alias in card.aliases:
                candidates.append((alias.lower(), card, 0.90))

        candidates.sort(key=lambda item: len(item[0]), reverse=True)
        for phrase, card, base_score in candidates:
            if f" {phrase} " in f" {cleaned} ":
                return card, base_score, phrase

        # 5. Fuzzy token / n-gram match using SequenceMatcher (skipping spatial/action stopwords)
        words = [w for w in cleaned.split() if w not in CARD_MATCH_STOPWORDS]
        ngrams: List[str] = list(words)
        for i in range(len(words) - 1):
            ngrams.append(f"{words[i]} {words[i + 1]}")

        best_card: Optional[CardDefinition] = None
        best_score = 0.0
        best_term = ""

        for term in ngrams:
            if len(term) < 3:
                continue
            for phrase, card, _ in candidates:
                ratio = SequenceMatcher(None, term, phrase).ratio()
                if card.name.lower() in preferred_set:
                    ratio += 0.04
                if ratio > best_score:
                    best_score = ratio
                    best_card = card
                    best_term = term

        if best_card and best_score >= 0.72:
            # Slightly penalize fuzzy match vs exact match
            return best_card, round(min(0.92, best_score * 0.95), 3), best_term

        return None, round(best_score, 3), best_term

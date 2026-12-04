"""Multi-command natural-language parser with card, action, location, and ambiguity extraction."""

from __future__ import annotations

import re
from typing import List, Optional, Tuple

from .card_db import CardDatabase
from .models import CardType, ParseResult, ParsedCommand
from .spatial import SpatialMapper

SEQUENCE_SPLIT_REGEX = re.compile(
    r"\s*(?:,|;|\band then\b|\bthen\b|\bafter that\b|\bfollowed by\b|\bnext\b)\s*",
    flags=re.IGNORECASE,
)

DEPLOY_VERBS = {
    "drop": ("deploy", 0.97),
    "deploy": ("deploy", 0.98),
    "place": ("deploy", 0.95),
    "put": ("deploy", 0.92),
    "play": ("deploy", 0.94),
    "spawn": ("deploy", 0.95),
    "send": ("deploy", 0.91),
    "summon": ("deploy", 0.93),
    "cycle": ("deploy", 0.90),
    "defend": ("deploy", 0.88),
    "counter": ("deploy", 0.88),
}

SPELL_VERBS = {
    "cast": ("cast", 0.98),
    "throw": ("cast", 0.95),
    "launch": ("cast", 0.94),
    "fire": ("cast", 0.88),
    "zap": ("cast", 0.90),
    "fireball": ("cast", 0.92),
    "arrows": ("cast", 0.90),
    "poison": ("cast", 0.90),
    "log": ("cast", 0.90),
    "use": ("cast", 0.90),
}

PREPOSITIONS = {
    "in",
    "on",
    "at",
    "to",
    "near",
    "behind",
    "by",
    "around",
    "over",
    "the",
    "my",
    "our",
    "their",
    "a",
    "an",
}


class CommandParser:
    """Parses multi-step natural language commands into structured, confidence-scored actions."""

    def __init__(self, card_db: CardDatabase, spatial_mapper: SpatialMapper) -> None:
        self.card_db = card_db
        self.spatial_mapper = spatial_mapper

    def _split_segments(self, text: str) -> List[str]:
        parts = [p.strip() for p in SEQUENCE_SPLIT_REGEX.split(text.strip()) if p.strip()]
        return parts if parts else [text.strip()]

    def _extract_action(
        self, segment: str, card_type: Optional[CardType]
    ) -> Tuple[str, float]:
        tokens = re.findall(r"[a-zA-Z0-9\.\-]+", segment.lower())
        for tok in tokens:
            if tok in SPELL_VERBS:
                return SPELL_VERBS[tok]
            if tok in DEPLOY_VERBS:
                verb, conf = DEPLOY_VERBS[tok]
                if card_type == CardType.SPELL:
                    return "cast", conf
                return verb, conf

        # Implicit verb when user says e.g. "Fireball the right bridge" or "Valkyrie center"
        if card_type == CardType.SPELL:
            return "cast", 0.84
        if card_type is not None:
            return "deploy", 0.82
        return "deploy", 0.65

    def _extract_card_candidate_phrase(self, segment: str) -> str:
        # Remove common action verbs and location prepositions to isolate card phrase if needed
        cleaned = re.sub(r"[^a-zA-Z0-9\.\s\-]", " ", segment.lower())
        tokens = cleaned.split()
        filtered = [t for t in tokens if t not in PREPOSITIONS and t not in DEPLOY_VERBS]
        return " ".join(filtered) if filtered else cleaned

    def parse(
        self,
        text: str,
        speech_confidence: float = 0.95,
        preferred_cards: Optional[List[str]] = None,
    ) -> ParseResult:
        cleaned_text = " ".join(text.strip().split())
        if not cleaned_text:
            return ParseResult(
                transcript="",
                commands=[],
                overall_confidence=0.0,
                clarification_needed=True,
                clarification_question="Command was empty. Please speak or type a card action.",
            )

        segments = self._split_segments(cleaned_text)
        parsed_commands: List[ParsedCommand] = []
        clarifications: List[str] = []

        for idx, segment in enumerate(segments):
            # Try matching card directly against segment first, then cleaned phrase
            card_def, card_conf, matched_query = self.card_db.match_card(
                segment, preferred_cards=preferred_cards
            )
            if card_def is None:
                candidate = self._extract_card_candidate_phrase(segment)
                card_def, card_conf_2, matched_query_2 = self.card_db.match_card(
                    candidate, preferred_cards=preferred_cards
                )
                if card_conf_2 > card_conf:
                    card_conf = card_conf_2
                    matched_query = matched_query_2

            # Location extraction
            (
                loc_key,
                loc_label,
                loc_conf,
                loc_ambiguous,
                loc_options,
                loc_clarification,
            ) = self.spatial_mapper.match_location_text(segment)

            action, action_conf = self._extract_action(
                segment, card_def.card_type if card_def else None
            )

            # Determine ambiguity / missing info
            ambiguous = loc_ambiguous
            clarification_q = loc_clarification
            options = list(loc_options)

            if card_def is None:
                ambiguous = True
                clarification_q = (
                    f"Could not recognize a valid Clash Royale card in '{segment}'."
                )
            elif loc_key is None and not loc_ambiguous:
                ambiguous = True
                options = ["center", "left_bridge", "right_bridge", "behind_king_tower"]
                clarification_q = (
                    f"Missing deployment location for {card_def.name}. "
                    f"Where should I place {card_def.name} (e.g., center, left bridge, or right bridge)?"
                )

            # Combined confidence weighted across speech, card, action, location
            if card_def is not None and loc_key is not None:
                raw_conf = (
                    0.30 * speech_confidence
                    + 0.35 * card_conf
                    + 0.15 * action_conf
                    + 0.20 * loc_conf
                )
            elif card_def is not None:
                raw_conf = 0.35 * speech_confidence + 0.40 * card_conf + 0.10 * action_conf
            else:
                raw_conf = 0.25 * speech_confidence + 0.25 * card_conf

            overall_conf = round(float(max(0.0, min(1.0, raw_conf))), 3)

            if clarification_q:
                clarifications.append(clarification_q)

            parsed_commands.append(
                ParsedCommand(
                    sequence_index=idx,
                    raw_segment=segment,
                    card=card_def.name if card_def else None,
                    matched_card_query=matched_query or None,
                    card_confidence=round(float(card_conf), 3),
                    action=action,
                    action_confidence=round(float(action_conf), 3),
                    location=loc_key,
                    location_label=loc_label,
                    location_confidence=round(float(loc_conf), 3),
                    overall_confidence=overall_conf,
                    ambiguous=ambiguous,
                    ambiguity_options=options,
                    clarification_question=clarification_q,
                )
            )

        min_conf = min((c.overall_confidence for c in parsed_commands), default=0.0)
        return ParseResult(
            transcript=cleaned_text,
            commands=parsed_commands,
            overall_confidence=round(min_conf, 3),
            clarification_needed=len(clarifications) > 0,
            clarification_question=clarifications[0] if clarifications else None,
        )

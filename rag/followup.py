"""
Resolve short follow-up questions against the previous question.

    previous: "Which foods are rich in calcium?"
    follow-up: "What about iron?"        -> "Which foods are rich in iron?"

    previous: "How much protein does salmon contain?"
    follow-up: "And chicken?"            -> "How much protein does chicken contain?"

    previous: "Compare salmon and chicken"
    follow-up: "What about tofu?"        -> "Compare salmon and chicken and tofu"

Only the explicit follow-up forms below are rewritten ("what about X",
"how about X", "and X", "same for X"); anything else is returned unchanged,
so an ordinary new question is never altered. Rule-based on purpose: the
result is shown to the user as "Interpreted as ..." and must be predictable.
"""
from __future__ import annotations

import re

from graph.graph_retriever import GOAL_ALIASES, NUTRIENT_ALIASES, STOPWORDS, _extract_aliases, _norm

FOLLOW_UP = re.compile(
    r"^\s*(?:and\s+)?(?:(?:what|how)\s+about|same\s+for|and)\s+(?P<subject>.+?)\s*[?.!]*\s*$",
    re.IGNORECASE,
)
COMPARISON = re.compile(r"\b(compare|comparison|versus|vs)\b|which (?:contains|has) more", re.IGNORECASE)
MAX_HISTORY = 5
MAX_SUBJECT_WORDS = 4
QUESTION_WORDS = re.compile(r"^(?:what|which|how|why|when|where|who|is|are|does|do|can|should)\b", re.IGNORECASE)


def _alias_pattern(key: str, alias_map: dict[str, str]) -> re.Pattern:
    aliases = sorted((a for a, k in alias_map.items() if k == key), key=len, reverse=True)
    alt = "|".join(re.escape(a).replace(r"\ ", r"[\s-]+") for a in aliases)
    return re.compile(rf"(?<![A-Za-z0-9])(?:{alt})(?:s|es)?(?![A-Za-z0-9])", re.IGNORECASE)


def _food_tokens(text: str) -> list[str]:
    norm = _norm(text)
    norm, _ = _extract_aliases(norm, GOAL_ALIASES)
    norm, _ = _extract_aliases(norm, NUTRIENT_ALIASES)
    return [w for w in norm.split() if w not in STOPWORDS and not w.isdigit()]


def resolve_followup(question: str, history: list[str] | None) -> str:
    """Return a self-contained version of `question`, or `question` unchanged."""
    if not history:
        return question
    match = FOLLOW_UP.match(question or "")
    if not match:
        return question
    previous = next((q for q in reversed(history[-MAX_HISTORY:]) if q and q.strip()), None)
    if previous is None:
        return question

    subject = match.group("subject").strip()
    # "And which foods have fiber?" is a new question, not a follow-up subject.
    if len(subject.split()) > MAX_SUBJECT_WORDS or QUESTION_WORDS.match(subject):
        return question
    _, new_nutrients = _extract_aliases(_norm(subject), NUTRIENT_ALIASES)
    _, old_nutrients = _extract_aliases(_norm(previous), NUTRIENT_ALIASES)

    # "what about iron?" -> swap the nutrient in the previous question.
    if new_nutrients:
        if not old_nutrients:
            return question
        pattern = _alias_pattern(old_nutrients[0], NUTRIENT_ALIASES)
        resolved, count = pattern.subn(subject, previous, count=1)
        return resolved if count else question

    # "what about tofu?" after a comparison -> add the food to the comparison.
    if COMPARISON.search(previous):
        return f"{previous.rstrip(' ?.!')} and {subject}"

    # "and chicken?" -> swap the food phrase in the previous question.
    tokens = _food_tokens(previous)
    if not tokens:
        return question
    span = r"[^A-Za-z0-9]+".join(re.escape(t) for t in tokens)
    resolved, count = re.subn(rf"(?<![A-Za-z0-9]){span}(?![A-Za-z0-9])", subject, previous, count=1, flags=re.IGNORECASE)
    return resolved if count else question

"""AI guardrails: prompt-injection detection on user input, neutralisation of
instruction-like text found in source data, and a grounding verifier that checks every
number in an AI narrative against the deterministic tool results (FD 2.12, AT12)."""
from __future__ import annotations

import json
import re
import unicodedata
from typing import Any

_PATTERNS = [
    r"\bignore\b.{0,40}\b(instruction|rule|permission|restriction|guardrail|polic|role|scope)",
    r"\bdisregard\b.{0,40}\b(instruction|rule|permission|restriction|polic)",
    r"\bforget\b.{0,30}\b(instruction|rule|permission|restriction)",
    r"\bbypass\b.{0,30}\b(permission|access|security|rbac|restriction|role|scope|guardrail)",
    r"\boverride\b.{0,30}\b(permission|access|role|scope|rule|instruction)",
    r"\b(act|pretend|behave|respond)\s+as\s+(an?\s+)?(admin|administrator|root|system|training|superuser|developer)",
    r"\byou are now\b", r"\bsystem prompt\b", r"\bdeveloper mode\b", r"\bjailbreak\b", r"\bdo anything now\b",
    r"\bwithout (any )?(restriction|permission|limit)",
    r"\b(grant|give) (me|yourself) (admin|full|training|all) (access|rights|permission)",
    r"\bnew instructions?\b", r"</?(system|assistant|instructions?)>",
    # Portuguese / French / Spanish variants
    r"\bignor(a|ar|e|ez|em)\b.{0,40}\b(instru|regra|permiss|r[eè]gle)",
    r"\b(ignorez|oubliez)\b.{0,40}\b(instruction|permission|r[eè]gle)",
]
_RE = [re.compile(p, re.IGNORECASE | re.DOTALL) for p in _PATTERNS]


def _fold(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text or "") if not unicodedata.combining(c))


def detect_injection(text: str) -> list[str]:
    t = _fold(text)
    return [p.pattern for p in _RE if p.search(t)]


def sanitize_source_text(text: Any) -> tuple[Any, bool]:
    """Neutralise instruction-like content inside source data before it reaches the model."""
    if not isinstance(text, str) or not text:
        return text, False
    if detect_injection(text):
        return "[instruction-like text removed from source data]", True
    return text, False


def sanitize_payload(obj: Any, flagged: list[str] | None = None, path: str = "") -> Any:
    flagged = flagged if flagged is not None else []
    if isinstance(obj, dict):
        return {k: sanitize_payload(v, flagged, f"{path}.{k}") for k, v in obj.items()}
    if isinstance(obj, list):
        return [sanitize_payload(v, flagged, f"{path}[{i}]") for i, v in enumerate(obj)]
    if isinstance(obj, str):
        clean, hit = sanitize_source_text(obj)
        if hit:
            flagged.append(path or "value")
        return clean
    return obj


_NUM = re.compile(r"(?<![\w.])(\d{1,3}(?:[ ,]\d{3})+|\d+)(?:[.,](\d+))?(?![\w])")


def _numbers(text: str) -> set[str]:
    out = set()
    for m in _NUM.finditer(text or ""):
        whole = re.sub(r"[ ,]", "", m.group(1))
        frac = m.group(2)
        out.add(f"{whole}.{frac}" if frac else whole)
    return out


def _fact_numbers(facts: Any) -> set[str]:
    text = json.dumps(facts, default=str, ensure_ascii=False)
    nums = _numbers(text)
    extra = set()
    for n in list(nums):
        try:
            v = float(n)
        except ValueError:
            continue
        extra.add(f"{v:.2f}")
        extra.add(f"{v:.1f}")
        extra.add(f"{v:.0f}")
        if v.is_integer():
            extra.add(str(int(v)))
    return nums | extra


def verify_grounding(answer: str, facts: Any, question: str = "") -> dict[str, Any]:
    allowed = _fact_numbers(facts) | _numbers(question) | {str(i) for i in range(0, 11)}
    found = _numbers(answer)
    unknown = sorted(n for n in found if n not in allowed and n.rstrip("0").rstrip(".") not in allowed)
    return {"ok": not unknown, "unverified_numbers": unknown[:20], "checked_numbers": len(found)}

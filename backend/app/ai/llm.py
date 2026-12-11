"""Thin LLM adapter (Anthropic Claude by default). When no key is configured, or the
provider fails, the agents fall back to deterministic templated answers built from the
same tool results, so the assistant always works and never invents values."""
from __future__ import annotations

import json
import logging
from typing import Any, Callable

from ..settings import settings

log = logging.getLogger("klx.ai")
_client = None


def llm_enabled() -> bool:
    if settings.llm_provider == "none":
        return False
    return bool(settings.anthropic_api_key)


def llm_status() -> dict[str, Any]:
    return {"enabled": llm_enabled(), "provider": "anthropic" if llm_enabled() else "deterministic",
            "model": settings.anthropic_model if llm_enabled() else None}


def _get_client():
    global _client
    if _client is None:
        import anthropic

        _client = anthropic.Anthropic(api_key=settings.anthropic_api_key)
    return _client


def _text(resp) -> str:
    return "".join(getattr(b, "text", "") for b in resp.content if getattr(b, "type", "") == "text").strip()


def complete(system: str, prompt: str, max_tokens: int = 900) -> str | None:
    if not llm_enabled():
        return None
    try:
        resp = _get_client().messages.create(model=settings.anthropic_model, max_tokens=max_tokens, system=system,
                                             messages=[{"role": "user", "content": prompt}])
        return _text(resp)
    except Exception as exc:  # noqa: BLE001
        log.warning("LLM call failed: %s", exc)
        return None


def tool_loop(system: str, question: str, tools: dict[str, tuple[Callable[..., Any], dict[str, Any], str]],
              sanitize: Callable[[Any], Any], max_steps: int = 4, max_tokens: int = 1200) -> tuple[str | None, list[dict[str, Any]]]:
    """Claude tool-use loop. Tool functions are pre-bound to the session scope; tool
    results are sanitised (source-data instructions neutralised) before the model sees them."""
    if not llm_enabled():
        return None, []
    specs = [{"name": n, "description": d, "input_schema": schema} for n, (_, schema, d) in tools.items()]
    messages: list[dict[str, Any]] = [{"role": "user", "content": question}]
    results: list[dict[str, Any]] = []
    try:
        client = _get_client()
        for _ in range(max_steps):
            resp = client.messages.create(model=settings.anthropic_model, max_tokens=max_tokens, system=system,
                                          tools=specs, messages=messages)
            if resp.stop_reason != "tool_use":
                return _text(resp), results
            messages.append({"role": "assistant", "content": [b.model_dump() if hasattr(b, "model_dump") else b for b in resp.content]})
            outs = []
            for b in resp.content:
                if getattr(b, "type", "") != "tool_use":
                    continue
                fn = tools.get(b.name, (None, None, None))[0]
                try:
                    out = fn(**(b.input or {})) if fn else {"status": "error", "message": f"unknown tool {b.name}"}
                except TypeError as exc:
                    out = {"status": "error", "message": f"bad arguments: {exc}"}
                out = sanitize(out)
                results.append({"tool": b.name, "args": b.input, "result": out})
                outs.append({"type": "tool_result", "tool_use_id": b.id, "content": json.dumps(out, default=str)[:60000]})
            messages.append({"role": "user", "content": outs})
        return None, results
    except Exception as exc:  # noqa: BLE001
        log.warning("LLM tool loop failed: %s", exc)
        return None, results

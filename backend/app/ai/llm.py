"""Thin LLM adapter. Default provider: OpenRouter (OpenAI-compatible chat completions), e.g.
meta/muse-ember-1.1:free routed only to the "meta" provider. Anthropic stays available with
LLM_PROVIDER=anthropic. When no key is configured, or the provider fails, the agents fall back to
deterministic templated answers built from the same tool results, so the assistant always works
and never invents values.

Both providers expose the same two functions:
  complete(system, prompt)        -> narrative text or None
  tool_loop(system, question, ..) -> (text or None, tool results), tools pre-bound to the session scope
"""
from __future__ import annotations

import json
import logging
from typing import Any, Callable

from ..settings import settings

log = logging.getLogger("klx.ai")
_client = None
_http = None

ToolMap = dict[str, tuple[Callable[..., Any], dict[str, Any], str]]


def provider() -> str:
    p = (settings.llm_provider or "auto").lower()
    if p == "none":
        return "none"
    if p == "openrouter":
        return "openrouter" if settings.openrouter_api_key else "none"
    if p == "anthropic":
        return "anthropic" if settings.anthropic_api_key else "none"
    if settings.openrouter_api_key:
        return "openrouter"
    if settings.anthropic_api_key:
        return "anthropic"
    return "none"


def llm_enabled() -> bool:
    return provider() != "none"


def llm_status() -> dict[str, Any]:
    p = provider()
    model = {"openrouter": settings.openrouter_model, "anthropic": settings.anthropic_model}.get(p)
    return {"enabled": p != "none", "provider": p if p != "none" else "deterministic", "model": model}


def complete(system: str, prompt: str, max_tokens: int = 900) -> str | None:
    p = provider()
    if p == "openrouter":
        text, _ = _or_loop(system, prompt, {}, lambda o: o, max_steps=1)
        return text
    if p == "anthropic":
        return _anthropic_complete(system, prompt, max_tokens)
    return None


def tool_loop(system: str, question: str, tools: ToolMap, sanitize: Callable[[Any], Any], max_steps: int = 4,
              max_tokens: int = 1200) -> tuple[str | None, list[dict[str, Any]]]:
    """Tool results are sanitised (source-data instructions neutralised) before the model sees them."""
    p = provider()
    if p == "openrouter":
        return _or_loop(system, question, tools, sanitize, max_steps)
    if p == "anthropic":
        return _anthropic_loop(system, question, tools, sanitize, max_steps, max_tokens)
    return None, []


# ----------------------------------------------------------------------------------------- OpenRouter
class _NoToolSupport(Exception):
    pass


def _or_post(body: dict[str, Any]) -> dict[str, Any]:
    global _http
    import httpx

    if _http is None:
        _http = httpx.Client(timeout=httpx.Timeout(90.0, connect=10.0))
    r = _http.post(f"{settings.openrouter_base_url.rstrip('/')}/chat/completions",
                   headers={"Authorization": f"Bearer {settings.openrouter_api_key}", "Content-Type": "application/json",
                            "HTTP-Referer": "https://klx-learning-hub.local", "X-Title": "KLX Learning Hub"},
                   content=json.dumps(body, default=str))
    if r.status_code >= 400:
        detail = r.text[:300]
        if body.get("tools") and r.status_code in (400, 404) and "tool" in detail.lower():
            raise _NoToolSupport(detail)
        raise RuntimeError(f"OpenRouter HTTP {r.status_code}: {detail}")
    data = r.json()
    if "error" in data:
        raise RuntimeError(f"OpenRouter error: {str(data['error'])[:300]}")
    return data


def _or_body(system: str, messages: list[dict[str, Any]], tools: ToolMap) -> dict[str, Any]:
    body: dict[str, Any] = {"model": settings.openrouter_model,
                            "messages": [{"role": "system", "content": system}, *messages],
                            "max_tokens": settings.openrouter_max_tokens}
    effort = (settings.openrouter_reasoning_effort or "").lower()
    if effort and effort != "none":
        body["reasoning"] = {"effort": effort}
    only = [x.strip() for x in settings.openrouter_provider_only.split(",") if x.strip()]
    if only:
        body["provider"] = {"only": only, "allow_fallbacks": False}
    if tools:
        body["tools"] = [{"type": "function", "function": {"name": n, "description": d, "parameters": schema}}
                         for n, (_, schema, d) in tools.items()]
    return body


def _or_loop(system: str, question: str, tools: ToolMap, sanitize: Callable[[Any], Any],
             max_steps: int = 4) -> tuple[str | None, list[dict[str, Any]]]:
    messages: list[dict[str, Any]] = [{"role": "user", "content": question}]
    results: list[dict[str, Any]] = []
    active = dict(tools)
    try:
        for _ in range(max_steps):
            try:
                data = _or_post(_or_body(system, messages, active))
            except _NoToolSupport as exc:
                # The model cannot call tools: answer from the facts already in the prompt.
                log.info("model has no tool support, answering without tools: %s", exc)
                active = {}
                data = _or_post(_or_body(system, messages, active))
            msg = (data.get("choices") or [{}])[0].get("message") or {}
            calls = msg.get("tool_calls") or []
            if not calls or not active:
                text = msg.get("content")
                if isinstance(text, list):
                    text = "".join(p.get("text", "") for p in text if isinstance(p, dict))
                return (text or "").strip() or None, results
            # keep the assistant turn, including reasoning_details unmodified, so the model can continue its reasoning
            turn: dict[str, Any] = {"role": "assistant", "content": msg.get("content") or "", "tool_calls": calls}
            if msg.get("reasoning_details") is not None:
                turn["reasoning_details"] = msg["reasoning_details"]
            messages.append(turn)
            for c in calls:
                fn_name = (c.get("function") or {}).get("name", "")
                try:
                    args = json.loads((c.get("function") or {}).get("arguments") or "{}")
                except json.JSONDecodeError:
                    args = {}
                fn = active.get(fn_name, (None, None, None))[0]
                try:
                    out = fn(**args) if fn else {"status": "error", "message": f"unknown tool {fn_name}"}
                except TypeError as exc:
                    out = {"status": "error", "message": f"bad arguments: {exc}"}
                out = sanitize(out)
                results.append({"tool": fn_name, "args": args, "result": out})
                messages.append({"role": "tool", "tool_call_id": c.get("id", ""), "content": json.dumps(out, default=str)[:60000]})
        return None, results
    except Exception as exc:  # noqa: BLE001
        log.warning("OpenRouter call failed: %s", exc)
        return None, results


# ----------------------------------------------------------------------------------------- Anthropic (optional)
def _get_client():
    global _client
    if _client is None:
        import anthropic

        _client = anthropic.Anthropic(api_key=settings.anthropic_api_key)
    return _client


def _text(resp) -> str:
    return "".join(getattr(b, "text", "") for b in resp.content if getattr(b, "type", "") == "text").strip()


def _anthropic_complete(system: str, prompt: str, max_tokens: int) -> str | None:
    try:
        resp = _get_client().messages.create(model=settings.anthropic_model, max_tokens=max_tokens, system=system,
                                             messages=[{"role": "user", "content": prompt}])
        return _text(resp)
    except Exception as exc:  # noqa: BLE001
        log.warning("LLM call failed: %s", exc)
        return None


def _anthropic_loop(system: str, question: str, tools: ToolMap, sanitize: Callable[[Any], Any], max_steps: int,
                    max_tokens: int) -> tuple[str | None, list[dict[str, Any]]]:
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


def research_call(system: str, prompt: str, *, web: bool = False, max_results: int = 3,
                  max_tokens: int = 7000) -> tuple[str | None, list[dict[str, Any]], str | None]:
    """One structured call for Regulatory DNA. Returns (text, cited sources, error).

    With web=True the OpenRouter `web` plugin runs a search and the returned annotations carry the
    cited pages' text, which the caller uses to verify quotes verbatim. Only OpenRouter supports this
    here; other providers return an explicit error instead of an unsourced answer.
    """
    p = provider()
    if p == "none":
        return None, [], "No language model is configured."
    if p != "openrouter":
        if web:
            return None, [], "Web research needs the OpenRouter provider."
        return _anthropic_complete(system, prompt, min(max_tokens, 4000)), [], None
    body = _or_body(system, [{"role": "user", "content": prompt}], {})
    body["max_tokens"] = max_tokens
    body["reasoning"] = {"effort": "low"}   # leave the budget for the answer, not hidden reasoning
    if web:
        body["plugins"] = [{"id": "web", "max_results": max_results}]
    try:
        data = _or_post(body)
    except Exception as exc:  # noqa: BLE001
        log.warning("research call failed: %s", exc)
        return None, [], str(exc)[:300]
    msg = (data.get("choices") or [{}])[0].get("message") or {}
    sources = []
    for a in msg.get("annotations") or []:
        c = a.get("url_citation") or {}
        if c.get("url"):
            sources.append({"url": c["url"], "title": c.get("title") or c["url"], "content": c.get("content") or ""})
    return (msg.get("content") or None), sources, None

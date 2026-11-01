"""Gemini API 呼び出しを Supabase に記録する（看板巡回など Python から）。"""

from __future__ import annotations

import os
from typing import Any

INPUT_USD_PER_M = {
    "gemini-2.5-flash": 0.30,
    "gemini-2.5-flash-lite": 0.10,
    "gemini-3.5-flash-lite": 0.30,
}
OUTPUT_USD_PER_M = {
    "gemini-2.5-flash": 2.50,
    "gemini-2.5-flash-lite": 0.40,
    "gemini-3.5-flash-lite": 2.50,
}


def _read_int(meta: dict[str, Any], keys: tuple[str, ...]) -> int:
    for key in keys:
        value = meta.get(key)
        if isinstance(value, (int, float)) and value >= 0:
            return int(value)
    return 0


def tokens_from_usage(meta: Any) -> tuple[int, int, int]:
    if not isinstance(meta, dict):
        return 0, 0, 0
    prompt = _read_int(meta, ("prompt_token_count", "promptTokenCount"))
    thinking = _read_int(meta, ("thoughts_token_count", "thoughtsTokenCount", "thinkingTokenCount"))
    output = _read_int(meta, ("candidates_token_count", "candidatesTokenCount"))
    if output == 0:
        total = _read_int(meta, ("total_token_count", "totalTokenCount"))
        if total > prompt:
            output = max(0, total - prompt - thinking)
    return prompt, output, thinking


def estimate_usd(model: str, prompt: int, output: int, thinking: int) -> float:
    key = (model or "").strip().lower()
    input_rate = INPUT_USD_PER_M.get(key, 0.30)
    output_rate = OUTPUT_USD_PER_M.get(key, 2.50)
    billed_output = max(0, output) + max(0, thinking)
    return round((max(0, prompt) * input_rate + billed_output * output_rate) / 1_000_000, 6)


def record_gemini_usage(db, *, source: str, model: str, usage: Any) -> None:
    if db is None:
        return
    meta = usage
    if hasattr(usage, "model_dump"):
        meta = usage.model_dump()
    elif hasattr(usage, "to_dict"):
        meta = usage.to_dict()
    prompt, output, thinking = tokens_from_usage(meta if isinstance(meta, dict) else {})
    estimated = estimate_usd(model, prompt, output, thinking)
    try:
        db.table("gemini_usage_events").insert(
            {
                "source": source[:64],
                "model": (model or "unknown")[:120],
                "prompt_tokens": prompt,
                "output_tokens": output,
                "thinking_tokens": thinking,
                "estimated_usd": estimated,
                "call_count": 1,
            }
        ).execute()
    except Exception as error:
        message = str(error)
        if "gemini_usage_events" not in message and "does not exist" not in message.lower():
            print(f"    ! 利用記録を書けませんでした: {message[:120]}", flush=True)

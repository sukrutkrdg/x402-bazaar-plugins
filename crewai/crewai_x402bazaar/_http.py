"""How this package asks the x402 Bazaar API: with a time limit, without following
redirects, and with the answer bounded and cleaned before an agent reads it.

The langchain and crewai packages each carry a copy of this file. Keep the copies
identical: tests/test_plugins.py compares them.
"""

import json
import math
import time
import unicodedata
from typing import Any, Callable, Optional, Tuple

# Just above the API's own 60 s limit, so that a paid answer is never cut off.
REQUEST_TIMEOUT_SECONDS = 65
MAX_RESPONSE_BYTES = 524_288
MAX_TEXT_LENGTH = 500
MAX_REASONS = 20
MAX_DEPTH = 12

VERDICTS = ("SAFE", "CAUTION", "AVOID", "UNKNOWN")
# What an agent should read when an answer holds no verdict, as after the free daily call.
NO_VERDICT = (
    "x402 Bazaar sent no verdict, so the token is NOT verified. The free daily call may be "
    "used up (1 per day per IP): pay per call, or try again tomorrow."
)

# Control, bidi, zero-width, private-use and surrogate characters: invisible to a person, not to a model.
_INVISIBLE = {"Cc", "Cf", "Co", "Cs"}


def _strip_invisible(text: str) -> str:
    return "".join(c for c in text if unicodedata.category(c) not in _INVISIBLE)


def clean_text(value: Any) -> str:
    """A text without invisible characters, at most 500 long. Anything that is not a str is ""."""
    return _strip_invisible(value).strip()[:MAX_TEXT_LENGTH] if isinstance(value, str) else ""


def clean_answer(value: Any, depth: int = 0) -> Any:
    """Clean every text in an answer and cap the prose. A string without a space (an address,
    calldata, a base64 transaction) keeps its full length."""
    if isinstance(value, str):
        text = _strip_invisible(value)
        return clean_text(text) if any(c.isspace() for c in text) else text
    if not isinstance(value, (dict, list)):
        return value
    if depth >= MAX_DEPTH:
        return None
    if isinstance(value, list):
        return [clean_answer(v, depth + 1) for v in value]
    return {clean_text(k): clean_answer(v, depth + 1) for k, v in value.items()}


def _read_json(response: Any) -> Any:
    deadline = time.monotonic() + REQUEST_TIMEOUT_SECONDS
    body = b""
    for chunk in response.iter_content(65_536):
        body += chunk
        if len(body) > MAX_RESPONSE_BYTES:
            raise ValueError("the answer is too large")
        if time.monotonic() > deadline:
            raise ValueError("the answer took too long")
    try:
        return json.loads(body)
    except ValueError:
        raise ValueError("the answer is not valid JSON") from None


def ask(get: Callable[..., Any], url: str, params: dict, headers: Optional[dict] = None) -> Tuple[int, dict]:
    """GET a cleaned JSON answer as (status, body).

    Never raises: a network error, a time-out or a body that cannot be read comes back as
    {"error": ...}, with status 0 when there was no usable response. Only status 200 is an
    answer: ``response.ok`` is also true for a redirect.
    """
    status = 0
    try:
        response = get(
            url, params=params, headers=headers, timeout=REQUEST_TIMEOUT_SECONDS, allow_redirects=False, stream=True
        )
        try:
            status = response.status_code
            body = clean_answer(_read_json(response))
        finally:
            response.close()
    except Exception as e:
        return (0 if status == 200 else status), {"error": clean_text(str(e)) or "the request failed"}
    return status, body if isinstance(body, dict) else {}


def unwrap(body: dict) -> dict:
    """The result of a call, without the {"data": ...} the free tier wraps it in."""
    data = body.get("data", body)
    return data if isinstance(data, dict) else {}


def pick_verdict(body: dict) -> Optional[dict]:
    """Pick the known fields out of a verdict answer and drop the rest. None when it holds no verdict."""
    raw = unwrap(body)
    if raw.get("verdict") not in VERDICTS:
        return None
    out = {k: clean_text(raw.get(k)) for k in ("address", "mint", "chain", "checkedAt") if clean_text(raw.get(k))}
    confidence, reasons, size = raw.get("confidence"), raw.get("reasons"), raw.get("recommendedMaxSizeUsd")
    is_size = isinstance(size, (int, float)) and not isinstance(size, bool) and math.isfinite(size) and size >= 0
    out.update(
        verdict=raw["verdict"],
        confidence=confidence if confidence in ("high", "medium") else "low",
        headline=clean_text(raw.get("headline")),
        reasons=[t for t in map(clean_text, reasons[:MAX_REASONS] if isinstance(reasons, list) else []) if t],
        recommendedMaxSizeUsd=size if is_size else None,
    )
    card_url = clean_text(raw.get("cardUrl"))
    if card_url.startswith("https://402.com.tr/"):
        out["cardUrl"] = card_url
    return out

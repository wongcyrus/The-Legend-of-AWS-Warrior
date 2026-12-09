"""Staging-only opt-in fault injection utilities for StatefulGrader testing.

Strictly disabled unless ENABLE_FAULT_INJECTION=true is explicitly configured
on a non-production stack or inside unit tests. Production CDK defaults this
environment variable to "false", so student payloads containing `inject_fault`
are completely ignored.
"""
from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
import os
from typing import Iterator, Optional, Set

SUPPORTED_FAULTS = frozenset(
    {
        "expired_token",
        "ws_disconnect",
        "cfn_throttled",
        "report_upload_fail",
    }
)

_ACTIVE_FAULT: ContextVar[Optional[str]] = ContextVar("stateful_active_fault", default=None)
_FIRED_ONCE_KEYS: ContextVar[Optional[Set[str]]] = ContextVar("stateful_fired_once_keys", default=None)


def is_fault_injection_enabled() -> bool:
    """Return True only when staging fault injection is explicitly enabled."""
    return os.getenv("ENABLE_FAULT_INJECTION", "").strip().lower() == "true"


def resolve_fault(requested: Optional[str] = None) -> Optional[str]:
    """Return a validated fault name only if ENABLE_FAULT_INJECTION=true; otherwise None."""
    if not is_fault_injection_enabled():
        return None
    candidate = str(requested or os.getenv("STATEFUL_INJECT_FAULT", "")).strip().lower()
    if candidate in SUPPORTED_FAULTS:
        return candidate
    return None


@contextmanager
def active_fault_context(requested: Optional[str] = None) -> Iterator[Optional[str]]:
    """Scope an injected fault to a single invocation so warm Lambdas never leak state."""
    resolved = resolve_fault(requested)
    token_fault = _ACTIVE_FAULT.set(resolved)
    token_keys = _FIRED_ONCE_KEYS.set(set())
    try:
        yield resolved
    finally:
        _ACTIVE_FAULT.reset(token_fault)
        _FIRED_ONCE_KEYS.reset(token_keys)


def current_fault() -> Optional[str]:
    """Return the active fault name if fault injection is enabled."""
    if not is_fault_injection_enabled():
        return None
    active = _ACTIVE_FAULT.get()
    if active:
        return active
    return resolve_fault(None)


def maybe_inject_fault(target_fault: str, *, once_key: Optional[str] = None) -> bool:
    """Return True when target_fault is active (optionally firing only once per once_key)."""
    if not is_fault_injection_enabled():
        return False
    if current_fault() != target_fault:
        return False
    if once_key:
        fired = _FIRED_ONCE_KEYS.get()
        if fired is not None:
            if once_key in fired:
                return False
            fired.add(once_key)
    return True

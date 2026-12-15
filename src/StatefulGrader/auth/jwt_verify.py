"""Amazon Cognito JWT verification and API Gateway claim extraction.

Uses Python stdlib for API Gateway authorizer claims and lazily imports cryptography
(bundled in StatefulGraderLayer) for RS256 JWKS verification on WebSocket / direct calls.
"""
from __future__ import annotations

import base64
import json
import os
import time
import urllib.request
from typing import Any, Callable, Dict, List, Optional, Set

_JWKS_CACHE: Dict[str, Dict[str, Any]] = {}
_JWKS_TTL_SECONDS = 900


class AuthError(ValueError):
    """Raised when a Cognito JWT or API Gateway authorizer context is missing or invalid."""


def _b64url_decode(segment: str) -> bytes:
    pad = "=" * ((4 - len(segment) % 4) % 4)
    return base64.urlsafe_b64decode(segment + pad)


def _b64url_to_int(segment: str) -> int:
    return int.from_bytes(_b64url_decode(segment), "big")


def parse_cognito_groups(raw: Any) -> Set[str]:
    """Normalize cognito:groups from API Gateway REST/HTTP authorizers or raw JWT claims."""
    if raw is None:
        return set()
    if isinstance(raw, (list, tuple, set)):
        return {str(g).strip() for g in raw if str(g).strip()}
    text = str(raw).strip()
    if not text:
        return set()
    if text.startswith("[") and text.endswith("]"):
        try:
            parsed = json.loads(text)
            if isinstance(parsed, list):
                return {str(g).strip() for g in parsed if str(g).strip()}
        except json.JSONDecodeError:
            inner = text[1:-1].strip()
            if not inner:
                return set()
            parts = inner.split(",") if "," in inner else inner.split()
            return {p.strip().strip('"').strip("'") for p in parts if p.strip()}
    return {p.strip() for p in text.split(",") if p.strip()}


def is_teacher(user: Optional[Dict[str, Any]]) -> bool:
    if not user or not isinstance(user, dict):
        return False
    groups = user.get("groups")
    if isinstance(groups, (set, list, tuple)):
        return "teachers" in groups
    return "teachers" in parse_cognito_groups(groups)


def bearer_token_from_event(event: Dict[str, Any]) -> str:
    headers = event.get("headers") or {}
    for k, v in headers.items():
        if str(k).lower() == "authorization":
            val = str(v or "").strip()
            if val.lower().startswith("bearer "):
                return val[7:].strip()
            return val
    return ""


def _fetch_jwks_default(jwks_url: str) -> Dict[str, Any]:
    req = urllib.request.Request(jwks_url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _get_jwks(
    issuer: str,
    *,
    force_refresh: bool = False,
    jwks_fetcher: Optional[Callable[[str], Dict[str, Any]]] = None,
    now_sec: Optional[float] = None,
) -> Dict[str, Any]:
    now = float(now_sec if now_sec is not None else time.time())
    cached = _JWKS_CACHE.get(issuer)
    if not force_refresh and cached and (now - cached["fetchedAt"] < _JWKS_TTL_SECONDS):
        return cached["jwks"]
    fetcher = jwks_fetcher or _fetch_jwks_default
    jwks = fetcher(f"{issuer}/.well-known/jwks.json")
    if not isinstance(jwks, dict) or not isinstance(jwks.get("keys"), list):
        raise AuthError("Invalid Cognito JWKS payload")
    _JWKS_CACHE[issuer] = {"fetchedAt": now, "jwks": jwks}
    return jwks


def _rsa_public_key_from_jwk(jwk: Dict[str, Any]) -> Any:
    from cryptography.hazmat.primitives.asymmetric import rsa

    if jwk.get("kty") != "RSA" or not jwk.get("n") or not jwk.get("e"):
        raise AuthError("Unsupported JWK key type")
    numbers = rsa.RSAPublicNumbers(_b64url_to_int(jwk["e"]), _b64url_to_int(jwk["n"]))
    return numbers.public_key()


def verify_cognito_jwt(
    token: str,
    *,
    user_pool_id: Optional[str] = None,
    client_id: Optional[str] = None,
    region: Optional[str] = None,
    expected_token_use: str = "id",
    jwks_fetcher: Optional[Callable[[str], Dict[str, Any]]] = None,
    now_sec: Optional[float] = None,
) -> Dict[str, Any]:
    """Verify a Cognito RS256 JWT signature and standard claims; return normalized user dict."""
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding

    raw_token = str(token or "").strip()
    if raw_token.lower().startswith("bearer "):
        raw_token = raw_token[7:].strip()
    parts = raw_token.split(".")
    if len(parts) != 3 or not all(parts):
        raise AuthError("Invalid JWT format")

    pool_id = (user_pool_id or os.getenv("COGNITO_USER_POOL_ID") or "").strip()
    expected_client = (client_id or os.getenv("COGNITO_CLIENT_ID") or "").strip()
    aws_region = (
        region
        or (pool_id.split("_", 1)[0] if "_" in pool_id else "")
        or os.getenv("AWS_REGION")
        or "us-east-1"
    ).strip()
    if not pool_id:
        raise AuthError("Cognito user pool is not configured")

    issuer = f"https://cognito-idp.{aws_region}.amazonaws.com/{pool_id}"

    try:
        header = json.loads(_b64url_decode(parts[0]).decode("utf-8"))
        claims = json.loads(_b64url_decode(parts[1]).decode("utf-8"))
        signature = _b64url_decode(parts[2])
    except Exception as exc:
        raise AuthError("Malformed JWT encoding") from exc

    if not isinstance(header, dict) or not isinstance(claims, dict):
        raise AuthError("Malformed JWT claims")
    if header.get("alg") != "RS256":
        raise AuthError("Unsupported JWT algorithm")
    kid = str(header.get("kid") or "").strip()
    if not kid:
        raise AuthError("Missing JWT kid")

    jwks = _get_jwks(issuer, force_refresh=False, jwks_fetcher=jwks_fetcher, now_sec=now_sec)
    matching = next((k for k in jwks.get("keys", []) if k.get("kid") == kid), None)
    if matching is None:
        jwks = _get_jwks(issuer, force_refresh=True, jwks_fetcher=jwks_fetcher, now_sec=now_sec)
        matching = next((k for k in jwks.get("keys", []) if k.get("kid") == kid), None)
    if matching is None:
        raise AuthError("Unknown JWT signing key")

    pub_key = _rsa_public_key_from_jwk(matching)
    signing_input = f"{parts[0]}.{parts[1]}".encode("ascii")
    try:
        pub_key.verify(signature, signing_input, padding.PKCS1v15(), hashes.SHA256())
    except Exception as exc:
        raise AuthError("Invalid JWT signature") from exc

    now = float(now_sec if now_sec is not None else time.time())
    if str(claims.get("iss") or "") != issuer:
        raise AuthError("Invalid JWT issuer")

    exp = claims.get("exp")
    if not isinstance(exp, (int, float)) or exp <= now:
        raise AuthError("JWT has expired")
    nbf = claims.get("nbf")
    if isinstance(nbf, (int, float)) and nbf > now + 60:
        raise AuthError("JWT not yet valid")

    token_use = str(claims.get("token_use") or "")
    if expected_token_use and token_use != expected_token_use:
        raise AuthError(f"Expected Cognito {expected_token_use} token")

    if expected_client:
        if token_use == "id":
            aud = claims.get("aud")
            aud_ok = aud == expected_client or (isinstance(aud, list) and expected_client in aud)
            if not aud_ok:
                raise AuthError("Invalid JWT audience")
        elif token_use == "access":
            if str(claims.get("client_id") or "") != expected_client:
                raise AuthError("Invalid access token client_id")

    email = str(claims.get("email") or "").strip().lower()
    if expected_token_use == "id" and not email:
        raise AuthError("Missing email claim in ID token")
    email_verified = claims.get("email_verified")
    if expected_token_use == "id" and (email_verified is False or str(email_verified).lower() == "false"):
        raise AuthError("Email address is not verified")

    groups = sorted(parse_cognito_groups(claims.get("cognito:groups")))
    return {
        "email": email,
        "sub": str(claims.get("sub") or ""),
        "username": str(claims.get("cognito:username") or claims.get("username") or email),
        "groups": groups,
        "claims": claims,
    }


def extract_verified_user(
    event: Dict[str, Any],
    *,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
    jwks_fetcher: Optional[Callable[[str], Dict[str, Any]]] = None,
    now_sec: Optional[float] = None,
) -> Dict[str, Any]:
    """Extract verified Cognito user identity from API Gateway authorizer claims or Bearer JWT."""
    rc = event.get("requestContext") or {}
    authorizer = rc.get("authorizer") or {}
    claims = authorizer.get("claims")
    if not isinstance(claims, dict):
        jwt_ctx = authorizer.get("jwt") or {}
        if isinstance(jwt_ctx, dict) and isinstance(jwt_ctx.get("claims"), dict):
            claims = jwt_ctx["claims"]

    if isinstance(claims, dict) and claims:
        email = str(claims.get("email") or "").strip().lower()
        if not email:
            raise AuthError("Missing verified email claim.")
        ev = claims.get("email_verified")
        if ev is False or str(ev).lower() == "false":
            raise AuthError("Email address is not verified.")
        groups = sorted(parse_cognito_groups(claims.get("cognito:groups")))
        return {
            "email": email,
            "sub": str(claims.get("sub") or ""),
            "username": str(claims.get("cognito:username") or claims.get("username") or email),
            "groups": groups,
            "claims": claims,
        }

    # Direct Lambda invocation or non-authorizer fallback: verify Bearer JWT cryptographically.
    token = bearer_token_from_event(event)
    if not token:
        raise AuthError("Authentication required.")
    if verify_jwt is not None:
        user = verify_jwt(token)
        if not isinstance(user, dict) or not str(user.get("email") or "").strip():
            raise AuthError("Invalid authentication token.")
        out = dict(user)
        out["email"] = str(out["email"]).strip().lower()
        out["groups"] = sorted(parse_cognito_groups(out.get("groups")))
        return out
    return verify_cognito_jwt(token, jwks_fetcher=jwks_fetcher, now_sec=now_sec)

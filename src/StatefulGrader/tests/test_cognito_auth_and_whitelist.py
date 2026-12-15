"""Comprehensive unit tests for Cognito RS256 JWKS verification, hybrid whitelist, and triggers."""
from __future__ import annotations

import base64
import json
import time
from typing import Any, Dict, List

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from auth.cognito_triggers import post_confirmation_handler, pre_signup_handler
from auth.jwt_verify import (
    AuthError,
    _JWKS_CACHE,
    extract_verified_user,
    is_teacher,
    parse_cognito_groups,
    verify_cognito_jwt,
)
from auth.whitelist import (
    CONFIG_SCOPE_KEY,
    EMAIL_PREFIX,
    evaluate_registration,
    load_whitelist_config,
)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _int_to_b64url(val: int) -> str:
    length = max(1, (val.bit_length() + 7) // 8)
    return _b64url(val.to_bytes(length, "big"))


def _make_rsa_keypair(kid: str = "kid-1"):
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub = priv.public_key().public_numbers()
    jwk = {
        "kty": "RSA",
        "kid": kid,
        "alg": "RS256",
        "use": "sig",
        "n": _int_to_b64url(pub.n),
        "e": _int_to_b64url(pub.e),
    }
    return priv, jwk


def _sign_jwt(priv, header: Dict[str, Any], claims: Dict[str, Any]) -> str:
    h_b64 = _b64url(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    c_b64 = _b64url(json.dumps(claims, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{c_b64}".encode("ascii")
    sig = priv.sign(signing_input, padding.PKCS1v15(), hashes.SHA256())
    return f"{h_b64}.{c_b64}.{_b64url(sig)}"


class FakeTable:
    def __init__(self, items: Dict[str, Dict[str, Any]] | None = None):
        self.items = dict(items or {})

    def get_item(self, Key: Dict[str, Any]) -> Dict[str, Any]:
        item = self.items.get(Key["scope_key"])
        return {"Item": dict(item)} if item is not None else {}

    def put_item(self, Item: Dict[str, Any]) -> Dict[str, Any]:
        self.items[Item["scope_key"]] = dict(Item)
        return {}


class FakeDdb:
    def __init__(self, table: FakeTable):
        self.table = table

    def Table(self, _name: str) -> FakeTable:
        return self.table


class FakeCognito:
    def __init__(self):
        self.group_calls: List[Dict[str, str]] = []

    def admin_add_user_to_group(self, **kwargs: str) -> Dict[str, Any]:
        self.group_calls.append(kwargs)
        return {}


def test_rs256_jwt_verification_and_claim_enforcement():
    _JWKS_CACHE.clear()
    priv1, jwk1 = _make_rsa_keypair("kid-1")
    priv2, jwk2 = _make_rsa_keypair("kid-2")
    pool_id = "us-east-1_TestPool123"
    client_id = "client-abc"
    issuer = f"https://cognito-idp.us-east-1.amazonaws.com/{pool_id}"
    now = 1_750_000_000

    fetches = {"count": 0, "keys": [jwk1]}

    def fetch_jwks(url: str) -> Dict[str, Any]:
        assert url == f"{issuer}/.well-known/jwks.json"
        fetches["count"] += 1
        return {"keys": list(fetches["keys"])}

    valid_claims = {
        "iss": issuer,
        "aud": client_id,
        "token_use": "id",
        "exp": now + 3600,
        "sub": "sub-001",
        "email": "Teacher@Example.Edu",
        "email_verified": True,
        "cognito:groups": ["teachers", "students"],
    }
    tok = _sign_jwt(priv1, {"alg": "RS256", "kid": "kid-1", "typ": "JWT"}, valid_claims)
    user = verify_cognito_jwt(
        tok,
        user_pool_id=pool_id,
        client_id=client_id,
        jwks_fetcher=fetch_jwks,
        now_sec=now,
    )
    assert user["email"] == "teacher@example.edu"
    assert user["groups"] == ["students", "teachers"]
    assert is_teacher(user) is True
    assert fetches["count"] == 1

    # Rotating key: unknown kid triggers a single forced JWKS refresh and succeeds.
    fetches["keys"] = [jwk1, jwk2]
    tok2 = _sign_jwt(priv2, {"alg": "RS256", "kid": "kid-2", "typ": "JWT"}, valid_claims)
    user2 = verify_cognito_jwt(
        tok2,
        user_pool_id=pool_id,
        client_id=client_id,
        jwks_fetcher=fetch_jwks,
        now_sec=now,
    )
    assert user2["email"] == "teacher@example.edu"
    assert fetches["count"] == 2

    # Reject expired token
    expired_tok = _sign_jwt(priv1, {"alg": "RS256", "kid": "kid-1"}, {**valid_claims, "exp": now - 1})
    with pytest.raises(AuthError, match="expired"):
        verify_cognito_jwt(expired_tok, user_pool_id=pool_id, client_id=client_id, jwks_fetcher=fetch_jwks, now_sec=now)

    # Reject wrong audience
    wrong_aud = _sign_jwt(priv1, {"alg": "RS256", "kid": "kid-1"}, {**valid_claims, "aud": "other-client"})
    with pytest.raises(AuthError, match="audience"):
        verify_cognito_jwt(wrong_aud, user_pool_id=pool_id, client_id=client_id, jwks_fetcher=fetch_jwks, now_sec=now)

    # Reject unverified email
    unverified = _sign_jwt(priv1, {"alg": "RS256", "kid": "kid-1"}, {**valid_claims, "email_verified": False})
    with pytest.raises(AuthError, match="verified"):
        verify_cognito_jwt(unverified, user_pool_id=pool_id, client_id=client_id, jwks_fetcher=fetch_jwks, now_sec=now)

    # Reject access token when ID token required
    access_tok = _sign_jwt(priv1, {"alg": "RS256", "kid": "kid-1"}, {**valid_claims, "token_use": "access"})
    with pytest.raises(AuthError, match="Expected Cognito id token"):
        verify_cognito_jwt(access_tok, user_pool_id=pool_id, client_id=client_id, jwks_fetcher=fetch_jwks, now_sec=now)

    # Reject tampered payload signature
    parts = tok.split(".")
    tampered_claims = _b64url(json.dumps({**valid_claims, "email": "evil@example.com"}).encode("utf-8"))
    with pytest.raises(AuthError, match="signature"):
        verify_cognito_jwt(
            f"{parts[0]}.{tampered_claims}.{parts[2]}",
            user_pool_id=pool_id,
            client_id=client_id,
            jwks_fetcher=fetch_jwks,
            now_sec=now,
        )


def test_extract_verified_user_from_apigw_claims_and_group_formats():
    assert parse_cognito_groups("[teachers students]") == {"teachers", "students"}
    assert parse_cognito_groups("teachers,students") == {"teachers", "students"}
    assert parse_cognito_groups(["students"]) == {"students"}

    ev = {
        "requestContext": {
            "authorizer": {
                "claims": {
                    "email": "Student@Example.Edu",
                    "email_verified": "true",
                    "sub": "abc-123",
                    "cognito:groups": "[students]",
                }
            }
        }
    }
    user = extract_verified_user(ev)
    assert user["email"] == "student@example.edu"
    assert user["groups"] == ["students"]
    assert is_teacher(user) is False

    # Missing claims and no Authorization header -> AuthError
    with pytest.raises(AuthError):
        extract_verified_user({"headers": {}})


def test_hybrid_whitelist_fails_closed_by_default_and_prevents_teacher_escalation():
    # Empty config -> fails closed for everyone
    empty_table = FakeTable()
    denied = evaluate_registration("anyone@example.edu", table=empty_table, env={})
    assert denied["allowed"] is False

    # Configured open-source domains & bootstrap teacher via env (zero hardcoded school domains)
    env = {
        "AUTH_REGISTRATION_MODE": "hybrid",
        "AUTH_STUDENT_DOMAINS": "example.org",
        "AUTH_TEACHER_DOMAINS": "example.edu",
        "AUTH_BOOTSTRAP_TEACHERS": "lead-instructor@example.edu",
        "AUTH_AUTO_TEACHER_DOMAINS": "false",
    }
    # Bootstrap teacher gets teacher role
    d_boot = evaluate_registration("Lead-Instructor@Example.Edu", table=empty_table, env=env)
    assert d_boot["allowed"] is True and d_boot["role"] == "teacher"

    # Non-bootstrap staff on teacher domain does NOT self-escalate to teacher unless autoApproveTeacherDomains=true
    d_staff = evaluate_registration("random-staff@example.edu", table=empty_table, env=env)
    assert d_staff["allowed"] is True and d_staff["role"] == "student"

    # Student domain gets student role
    d_stu = evaluate_registration("alice@example.org", table=empty_table, env=env)
    assert d_stu["allowed"] is True and d_stu["role"] == "student"

    # Outsider rejected
    d_out = evaluate_registration("outsider@example.net", table=empty_table, env=env)
    assert d_out["allowed"] is False

    # Exact email override in DynamoDB allows guest student and explicit co-teacher
    table = FakeTable(
        {
            f"{EMAIL_PREFIX}guest@example.net": {"scope_key": f"{EMAIL_PREFIX}guest@example.net", "role": "student", "enabled": True},
            f"{EMAIL_PREFIX}co-teacher@example.edu": {"scope_key": f"{EMAIL_PREFIX}co-teacher@example.edu", "role": "teacher", "enabled": True},
            f"{EMAIL_PREFIX}blocked@example.org": {"scope_key": f"{EMAIL_PREFIX}blocked@example.org", "role": "student", "enabled": False},
        }
    )
    assert evaluate_registration("guest@example.net", table=table, env=env)["allowed"] is True
    assert evaluate_registration("co-teacher@example.edu", table=table, env=env)["role"] == "teacher"
    assert evaluate_registration("blocked@example.org", table=table, env=env)["allowed"] is False

    # Invite-only mode overrides domains
    table.put_item({"scope_key": CONFIG_SCOPE_KEY, "mode": "invite-only", "studentDomains": ["example.org"]})
    assert evaluate_registration("alice@example.org", table=table, env=env)["allowed"] is False
    assert evaluate_registration("guest@example.net", table=table, env=env)["allowed"] is True
    assert load_whitelist_config(table, env=env)["mode"] == "invite-only"


def test_pre_signup_and_post_confirmation_triggers():
    table = FakeTable(
        {
            f"{EMAIL_PREFIX}invited-teacher@example.edu": {
                "scope_key": f"{EMAIL_PREFIX}invited-teacher@example.edu",
                "role": "teacher",
                "enabled": True,
            }
        }
    )
    ddb = FakeDdb(table)
    env = {
        "AUTH_WHITELIST_TABLE": "AuthWhitelistTable",
        "AUTH_REGISTRATION_MODE": "hybrid",
        "AUTH_STUDENT_DOMAINS": "example.org",
    }

    # PreSignUp allows whitelisted student and NEVER auto-verifies email
    ev_ok = {
        "triggerSource": "PreSignUp_SignUp",
        "request": {"userAttributes": {"email": "s1@example.org"}},
        "response": {},
    }
    res = pre_signup_handler(ev_ok, dynamodb=ddb, env=env)
    assert res["response"]["autoConfirmUser"] is False
    assert res["response"]["autoVerifyEmail"] is False

    # PreSignUp rejects outsider
    ev_deny = {
        "triggerSource": "PreSignUp_SignUp",
        "request": {"userAttributes": {"email": "stranger@example.net"}},
        "response": {},
    }
    with pytest.raises(ValueError, match="restricted"):
        pre_signup_handler(ev_deny, dynamodb=ddb, env=env)

    # PreSignUp always allows instructor AdminCreateUser invitations
    ev_admin = {
        "triggerSource": "PreSignUp_AdminCreateUser",
        "request": {"userAttributes": {"email": "special@example.net"}},
        "response": {},
    }
    assert pre_signup_handler(ev_admin, dynamodb=ddb, env=env) is ev_admin

    # PostConfirmation assigns students group for student, teachers+students for whitelisted teacher
    cognito = FakeCognito()
    post_confirmation_handler(
        {
            "triggerSource": "PostConfirmation_ConfirmSignUp",
            "userPoolId": "us-east-1_Pool",
            "userName": "u-student",
            "request": {"userAttributes": {"email": "s1@example.org"}},
        },
        dynamodb=ddb,
        cognito_client=cognito,
        env=env,
    )
    assert cognito.group_calls == [{"UserPoolId": "us-east-1_Pool", "Username": "u-student", "GroupName": "students"}]

    cognito.group_calls.clear()
    post_confirmation_handler(
        {
            "triggerSource": "PostConfirmation_ConfirmSignUp",
            "userPoolId": "us-east-1_Pool",
            "userName": "u-teacher",
            "request": {"userAttributes": {"email": "invited-teacher@example.edu"}},
        },
        dynamodb=ddb,
        cognito_client=cognito,
        env=env,
    )
    assert [c["GroupName"] for c in cognito.group_calls] == ["teachers", "students"]

"""Unit tests for GraderConfigRepository, /grader-options, /admin/grader-config, and WS toggle enforcement."""
from datetime import datetime, timezone
import json
from typing import Any, Dict, List

from common.database.repositories import GraderConfigRepository
from game_ws_handler.app import handle_event
from grader_config_handler.app import handle_request


class _InMemoryConfigTable:
    def __init__(self) -> None:
        self.rows: Dict[tuple[str, str], Dict[str, Any]] = {}

    def get_item(self, Key: Dict[str, str]) -> Dict[str, Any]:
        item = self.rows.get((Key["kind"], Key["id"]))
        return {"Item": dict(item)} if item else {}

    def put_item(self, Item: Dict[str, Any]) -> None:
        self.rows[(Item["kind"], Item["id"])] = dict(Item)

    def query(self, **_kwargs) -> Dict[str, Any]:
        # boto3 KeyConditionExpression is opaque in simple fakes; inspect filter values cleanly via repo wrapper.
        return {"Items": list(self.rows.values())}


class _InMemoryGraderConfigRepo(GraderConfigRepository):
    def __init__(self) -> None:
        super().__init__(table_name="GraderConfigTable")
        self._store: Dict[tuple[str, str], Dict[str, Any]] = {}

    def get_item(self, kind: str, item_id: str):
        item = self._store.get((kind, item_id))
        return dict(item) if item else None

    def list_by_kind(self, kind: str) -> List[Dict[str, Any]]:
        items = [dict(v) for (k, _), v in self._store.items() if k == kind]
        return sorted(items, key=lambda i: (int(i.get("order", 100)), str(i.get("id", ""))))

    @property
    def table(self):
        repo = self

        class _T:
            def put_item(self, Item):
                repo._store[(Item["kind"], Item["id"])] = dict(Item)

        return _T()


class _FakeKeyRepo:
    def __init__(self, mapping: Dict[str, str]) -> None:
        self.mapping = mapping

    def get_email(self, key: str) -> str:
        if key not in self.mapping:
            raise ValueError("Invalid API key")
        return self.mapping[key]


def test_independent_backend_toggles_and_source_access_rules():
    repo = _InMemoryGraderConfigRepo()
    repo.set_backend("csharp", enabled=True)
    repo.set_backend("python", enabled=True)
    repo.set_source("game01", enabled=True, source="s3://b/game01.zip", label="Pack 1", order=1)
    repo.set_source(
        "game02",
        enabled=True,
        source="s3://b/game02.zip",
        label="Timed Pack 2",
        order=2,
        starts_at="2026-12-01T00:00:00Z",
        ends_at="2026-12-31T23:59:59Z",
        allowed_emails=["alice@example.com"],
    )
    repo.set_source("game03", enabled=False, source="s3://b/game03.zip", label="Disabled Pack 3", order=3)

    now = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc)
    # Alice sees Python backend with game01 and game02 (legacy csharp is ignored; disabled game03 hidden; never exposes s3://).
    alice_opts = repo.list_available_options(email="alice@example.com", now=now)
    assert [b["id"] for b in alice_opts["backends"]] == ["python"]
    py_sources = alice_opts["backends"][0]["sources"]
    assert [s["id"] for s in py_sources] == ["game01", "game02"]
    assert "s3://" not in json.dumps(alice_opts)

    # Bob is not in game02 allowedEmails -> only sees game01.
    bob_opts = repo.list_available_options(email="bob@example.com", now=now)
    assert [s["id"] for s in bob_opts["backends"][0]["sources"]] == ["game01"]

    # After game02 endsAt, even Alice cannot access game02.
    after_end = datetime(2027, 1, 1, 0, 0, tzinfo=timezone.utc)
    ok, reason, _ = repo.evaluate_source_access("game02", email="alice@example.com", now=after_end)
    assert ok is False and "closed" in reason

    # Disable Python independently -> no backends returned.
    repo.set_backend("python", enabled=False)
    opts_none = repo.list_available_options(email="alice@example.com", now=now)
    assert opts_none["backends"] == []


def test_admin_endpoint_and_grader_options_handler():
    repo = _InMemoryGraderConfigRepo()
    keys = _FakeKeyRepo({"k-alice": "alice@example.com"})

    # Reject wrong admin secret
    denied = handle_request(
        {"httpMethod": "GET", "path": "/Prod/admin/grader-config", "headers": {"x-admin-secret": "wrong"}},
        config_repo=repo,
        secret_hash="topsecret",
    )
    assert denied["statusCode"] == 403

    # Update backend & source via POST /admin/grader-config
    res_b = handle_request(
        {
            "httpMethod": "POST",
            "path": "/Prod/admin/grader-config",
            "headers": {"x-admin-secret": "topsecret"},
            "body": json.dumps({"kind": "BACKEND", "id": "csharp", "enabled": False}),
        },
        config_repo=repo,
        secret_hash="topsecret",
    )
    assert res_b["statusCode"] == 200
    assert repo.is_backend_enabled("csharp") is False

    res_s = handle_request(
        {
            "httpMethod": "POST",
            "path": "/Prod/admin/grader-config",
            "headers": {"x-admin-secret": "topsecret"},
            "body": json.dumps(
                {
                    "kind": "PYTHON_SOURCE",
                    "id": "game01",
                    "enabled": True,
                    "source": "s3://bucket/sources/game01.zip",
                    "label": "Lab 1",
                }
            ),
        },
        config_repo=repo,
        secret_hash="topsecret",
    )
    assert res_s["statusCode"] == 200

    # Student GET /grader-options sees only python + game01
    student = handle_request(
        {"httpMethod": "GET", "path": "/Prod/grader-options", "headers": {"x-api-key": "k-alice"}},
        config_repo=repo,
        api_key_repo=keys,
    )
    assert student["statusCode"] == 200
    payload = json.loads(student["body"])
    assert [b["id"] for b in payload["backends"]] == ["python"]
    assert payload["backends"][0]["sources"][0]["id"] == "game01"


def test_ws_handler_enforces_python_toggle_but_allows_reset_cleanup():
    repo = _InMemoryGraderConfigRepo()
    repo.set_backend("python", enabled=True)
    repo.set_source("game01", enabled=False, source="s3://b/game01.zip")

    class _AllowAll:
        def claim_request(self, *_a, **_kw): return True
        def acquire(self, *_a, **_kw): return True
        def release(self, *_a, **_kw): pass

    pushed = []
    invoked = []
    base = {
        "requestContext": {"routeKey": "$default", "connectionId": "c1", "domainName": "ws", "stage": "ws"},
        "body": json.dumps({"action": "talk", "apiKey": "k1", "game": "game01"}),
    }

    # talk blocked when game01 disabled
    blocked = handle_event(
        base,
        api_key_repo=_FakeKeyRepo({"k1": "alice@example.com"}),
        throttle_repo=_AllowAll(),
        guard_repo=_AllowAll(),
        config_repo=repo,
        invoker=lambda arn, p: invoked.append(p) or "id",
        send_ws=lambda _e, _c, m: pushed.append(m),
        command_function_arn="arn:cmd",
    )
    assert blocked["statusCode"] == 403
    assert "disabled" in pushed[-1]["data"]["message"].lower()
    assert len(invoked) == 0

    # reset still allowed for cleanup even when source is disabled
    reset_ev = {
        "requestContext": {"routeKey": "$default", "connectionId": "c1", "domainName": "ws", "stage": "ws"},
        "body": json.dumps({"action": "reset", "apiKey": "k1", "game": "game01"}),
    }
    allowed = handle_event(
        reset_ev,
        api_key_repo=_FakeKeyRepo({"k1": "alice@example.com"}),
        throttle_repo=_AllowAll(),
        guard_repo=_AllowAll(),
        config_repo=repo,
        invoker=lambda arn, p: invoked.append(p) or "id",
        send_ws=lambda _e, _c, m: pushed.append(m),
        command_function_arn="arn:cmd",
    )
    assert allowed["statusCode"] == 200
    assert len(invoked) == 1


def test_grader_options_avoids_duplicate_source_query_and_n_plus_one_get_item():
    class _CountingGraderConfigRepo(_InMemoryGraderConfigRepo):
        def __init__(self) -> None:
            super().__init__()
            self.get_item_calls = 0
            self.list_calls: List[str] = []

        def get_item(self, kind: str, item_id: str):
            self.get_item_calls += 1
            return super().get_item(kind, item_id)

        def list_by_kind(self, kind: str) -> List[Dict[str, Any]]:
            self.list_calls.append(kind)
            return super().list_by_kind(kind)

    repo = _CountingGraderConfigRepo()
    repo.set_backend("python", enabled=True)
    repo.set_source("game01", enabled=True, source="s3://b/game01.zip", label="Pack 1", order=1)
    repo.set_source(
        "game02",
        enabled=True,
        source="s3://b/game02.zip",
        label="Alice Only",
        order=2,
        allowed_emails=["alice@example.com"],
    )
    repo.set_source("game03", enabled=False, source="s3://b/game03.zip", label="Disabled", order=3)

    # Reset counters accumulated during fixture setup.
    repo.get_item_calls = 0
    repo.list_calls.clear()

    resp = handle_request(
        {"httpMethod": "GET", "path": "/Prod/grader-options", "headers": {"x-api-key": "k-alice"}},
        config_repo=repo,
        api_key_repo=_FakeKeyRepo({"k-alice": "alice@example.com"}),
    )
    assert resp["statusCode"] == 200
    payload = json.loads(resp["body"])
    assert [s["id"] for s in payload["backends"][0]["sources"]] == ["game01", "game02"]
    assert repo.list_calls.count("PYTHON_SOURCE") == 1
    assert repo.list_calls.count("BACKEND") == 1
    assert repo.get_item_calls == 0

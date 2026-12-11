"""Tests for Account B isolation, expired session handling, session rendering, and source zipping."""
import json
import os
from pathlib import Path
import zipfile

from botocore.exceptions import ClientError
import pytest

from common.aws_credentials import (
    ExpiredAwsSessionError,
    StudentAwsCredentials,
    build_isolated_pytest_env,
    verify_student_aws_credentials,
)
from common.session import generate_session
from scripts.upload_game_source import build_game_source_zip


def test_verify_student_aws_credentials_success_and_expired():
    creds = StudentAwsCredentials(
        email="alice@example.com",
        account_id="",
        access_key_id="ASIATESTKEY",
        secret_access_key="SECRET",
        session_token="TOKEN",
        region="us-east-1",
    )

    class OkSts:
        def get_caller_identity(self):
            return {"Account": "123456789012"}

    class OkSession:
        def client(self, svc, region_name=None):
            assert svc == "sts"
            assert region_name == "us-east-1"
            return OkSts()

    verified = verify_student_aws_credentials(creds, session=OkSession())
    assert verified.account_id == "123456789012"
    assert verified.lab_role_arn == "arn:aws:iam::123456789012:role/LabRole"

    class ExpiredSts:
        def get_caller_identity(self):
            raise ClientError(
                {"Error": {"Code": "ExpiredToken", "Message": "Token expired"}},
                "GetCallerIdentity",
            )

    class ExpiredSession:
        def client(self, svc, region_name=None):
            return ExpiredSts()

    with pytest.raises(ExpiredAwsSessionError, match="expired"):
        verify_student_aws_credentials(creds, session=ExpiredSession())

    class VocCancelSts:
        def get_caller_identity(self):
            raise ClientError(
                {
                    "Error": {
                        "Code": "AccessDenied",
                        "Message": "User is not authorized with an explicit deny in a session policy arn:aws:iam::123456789012:policy/voc-cancel-cred",
                    }
                },
                "GetCallerIdentity",
            )

    class VocCancelSession:
        def client(self, svc, region_name=None):
            return VocCancelSts()

    with pytest.raises(ExpiredAwsSessionError, match="expired"):
        verify_student_aws_credentials(creds, session=VocCancelSession())


def test_build_isolated_pytest_env_does_not_mutate_parent(monkeypatch, tmp_path: Path):
    monkeypatch.setenv("AWS_PROFILE", "default")
    monkeypatch.setenv("AWS_CONTAINER_CREDENTIALS_RELATIVE_URI", "/v2/creds")
    monkeypatch.delenv("AWS_ACCESS_KEY_ID", raising=False)

    creds = StudentAwsCredentials(
        email="alice@example.com",
        account_id="123456789012",
        access_key_id="ASIATESTKEY",
        secret_access_key="SECRET",
        session_token="SESSIONTOK",
        region="us-west-2",
    )
    sess_file = tmp_path / "json_input.json"
    sess_file.write_text("{}", encoding="utf-8")

    child = build_isolated_pytest_env(creds, session_json_path=sess_file, extra_pythonpaths=["/tmp/game01"])
    assert child["AWS_ACCESS_KEY_ID"] == "ASIATESTKEY"
    assert child["AWS_SECRET_ACCESS_KEY"] == "SECRET"
    assert child["AWS_SESSION_TOKEN"] == "SESSIONTOK"
    assert child["AWS_REGION"] == "us-west-2"
    assert child["AWS_DEFAULT_REGION"] == "us-west-2"
    assert child["AWS_GAME_SESSION_JSON"] == str(sess_file)
    assert child["PYTHONDONTWRITEBYTECODE"] == "1"
    assert "AWS_PROFILE" not in child
    assert "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI" not in child
    assert child["PYTHONPATH"].split(os.pathsep)[0] == "/tmp/game01"
    assert any(p in child["PYTHONPATH"].split(os.pathsep) for p in __import__("sys").path if p)

    # Parent Lambda process env remains untouched.
    assert os.environ.get("AWS_PROFILE") == "default"
    assert "AWS_ACCESS_KEY_ID" not in os.environ


def test_generate_session_deterministic_across_calls(tmp_path: Path):
    task_dir = tmp_path / "game01" / "001_sqs"
    task_dir.mkdir(parents=True)
    (task_dir / "session.json").write_text(
        json.dumps(
            {
                "queue_name": "{{student_id()}}-{{random_name()}}-{{random_number(100,999)}}",
            }
        ),
        encoding="utf-8",
    )

    s1 = generate_session("alice@example.com", "game01", "001_sqs", test_base_path=str(tmp_path))
    s2 = generate_session("alice@example.com", "game01", "001_sqs", test_base_path=str(tmp_path))
    assert s1 == s2
    assert s1["queue_name"].startswith("alice-")
    assert s1["stack_name"].startswith("aws-game-")

    task2_dir = tmp_path / "game01" / "002_sqs"
    task2_dir.mkdir(parents=True)
    (task2_dir / "session.json").write_text(
        json.dumps(
            {
                "queue_name": "{{student_id()}}-{{random_name()}}-{{random_number(100,999)}}",
            }
        ),
        encoding="utf-8",
    )
    s_other = generate_session("alice@example.com", "game01", "002_sqs", test_base_path=str(tmp_path))
    assert s_other["queue_name"] != s1["queue_name"]
    assert s_other["stack_name"] != s1["stack_name"]
    assert s_other["answer_stack_name"] != s1["answer_stack_name"]


def test_build_game_source_zip_excludes_secrets_and_caches(tmp_path: Path):
    repo = tmp_path / "repo"
    (repo / "helper").mkdir(parents=True)
    (repo / "tests" / "game01" / "101_vpc").mkdir(parents=True)
    (repo / "tests" / "game01" / "__pycache__").mkdir(parents=True)
    (repo / "conftest.py").write_text("# conftest\n", encoding="utf-8")
    (repo / "helper" / "aws_cfn_helper.py").write_text("# helper\n", encoding="utf-8")
    (repo / "tests" / "game01" / "101_vpc" / "session.json").write_text("{}", encoding="utf-8")
    (repo / "tests" / "game01" / "101_vpc" / "metadata.json").write_text('{"title":"VPC"}', encoding="utf-8")
    (repo / "tests" / "game01" / "catalog.json").write_text("{}", encoding="utf-8")
    (repo / "tests" / "game01" / "task_ideas_memory.json").write_text("{}", encoding="utf-8")
    (repo / "tests" / "game01" / "__pycache__" / "x.pyc").write_bytes(b"pyc")
    (repo / "reports").mkdir(parents=True)
    (repo / "reports" / "trace_events.jsonl").write_text("{}\n", encoding="utf-8")
    (repo / "reports" / "pack_verification_report_game01.json").write_text("{}", encoding="utf-8")
    (repo / ".env").write_text("SECRET=1", encoding="utf-8")
    (repo / "awsTestConfig.json").write_text("{}", encoding="utf-8")

    out_zip = tmp_path / "out.zip"
    build_game_source_zip(repo, out_zip, game="game01")
    with zipfile.ZipFile(out_zip, "r") as zf:
        names = set(zf.namelist())
    assert "conftest.py" in names
    assert "helper/aws_cfn_helper.py" in names
    assert "tests/game01/101_vpc/session.json" in names
    assert "tests/game01/101_vpc/metadata.json" in names
    assert "tests/game01/catalog.json" not in names
    assert "tests/game01/task_ideas_memory.json" not in names
    assert "reports/trace_events.jsonl" not in names
    assert "reports/pack_verification_report_game01.json" not in names
    assert "awsTestConfig.json" not in names
    assert ".env" not in names

"""Runs individual stateful pytest phases in isolated Account B subprocesses."""
import json
import logging
import os
from pathlib import Path
from typing import Any, Dict, Optional, Tuple
import uuid

from common.aws_credentials import StudentAwsCredentials, build_isolated_pytest_env
from common.fault_injection import maybe_inject_fault
from common.pytest_runner import get_root_path, run_phase_pytest, validate_identifier
from common.s3 import upload_test_report
from common.status import TestResult

logger = logging.getLogger(__name__)


class TestRunner:
    """Executes phase tests using pre-rendered session_data and Account B credentials."""

    def __init__(self, *, game_source_repo: Any = None, s3_client: Any = None) -> None:
        self.game_source_repo = game_source_repo
        self.s3_client = s3_client

    def run_phase(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
        phase_id: str,
        session_data: Dict[str, Any],
        creds: StudentAwsCredentials,
        timeout_seconds: Optional[int] = None,
    ) -> Tuple[TestResult, str]:
        safe_game = validate_identifier(game, "game")
        safe_task_id = validate_identifier(task_id, "task_id")
        root_dir = Path(get_root_path(safe_game))
        tmp_base = Path(os.getenv("STATEFUL_TMP_ROOT", "/tmp"))
        tmp_base.mkdir(parents=True, exist_ok=True)
        run_uid = uuid.uuid4().hex[:12]
        session_file = tmp_base / f"json_input_{safe_game}_{safe_task_id}_{run_uid}.json"
        report_file = tmp_base / f"report_{safe_game}_{safe_task_id}_{phase_id}_{run_uid}.html"

        clean_session = {
            str(k): str(v)
            for k, v in session_data.items()
            if not str(k).startswith("$")
        }
        clean_session["account_id"] = creds.account_id
        clean_session["aws_region"] = creds.region
        clean_session["lab_role_arn"] = creds.lab_role_arn

        session_file.write_text(json.dumps(clean_session, indent=2), encoding="utf-8")
        if report_file.exists():
            report_file.unlink()

        child_env = build_isolated_pytest_env(
            creds,
            session_json_path=session_file,
            extra_pythonpaths=[str(root_dir)],
        )

        report_url = ""
        try:
            result = run_phase_pytest(
                phase_id,
                safe_game,
                safe_task_id,
                child_env=child_env,
                timeout_seconds=timeout_seconds,
                report_path=str(report_file),
                game_source_repo=self.game_source_repo,
                s3_client=self.s3_client,
            )

            should_upload_report = report_file.exists() and (
                result != TestResult.OK or phase_id == "check"
            )
            if should_upload_report:
                try:
                    if maybe_inject_fault("report_upload_fail"):
                        raise RuntimeError("Injected S3 test report upload failure")
                    report_url = upload_test_report(
                        str(report_file),
                        email=email,
                        game=safe_game,
                        task_id=safe_task_id,
                        phase_id=phase_id,
                        s3_client=self.s3_client,
                    )
                except Exception as exc:
                    logger.warning(
                        "Failed to upload HTML test report for %s/%s: %s",
                        safe_game,
                        safe_task_id,
                        exc,
                    )
                    report_url = ""
            return result, report_url
        finally:
            if session_file.exists():
                session_file.unlink(missing_ok=True)
            if report_file.exists():
                report_file.unlink(missing_ok=True)

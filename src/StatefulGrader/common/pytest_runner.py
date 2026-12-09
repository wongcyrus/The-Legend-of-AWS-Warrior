"""S3 source caching, safe archive extraction, and subprocess pytest execution."""
import logging
import os
from pathlib import Path
import shutil
import subprocess
import sys
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse
import zipfile

import boto3

from common.database.repositories import GameSourceRepository
from common.status import GamePhrase, TestResult

logger = logging.getLogger(__name__)

DEFAULT_PYTEST_TIMEOUT_SECONDS = 300

MAPPING = {
    GamePhrase.SETUP: "01_setup",
    GamePhrase.READY: "02_ready",
    GamePhrase.ANSWER: "03_answer",
    GamePhrase.CHALLENGE: "04_challenge",
    GamePhrase.CHECK: "05_check",
    GamePhrase.CLEANUP: "06_cleanup",
}

GAME_PHRASE_ORDER = [
    GamePhrase.SETUP,
    GamePhrase.READY,
    GamePhrase.ANSWER,
    GamePhrase.CHALLENGE,
    GamePhrase.CHECK,
    GamePhrase.CLEANUP,
]


def get_root_path(game: str) -> str:
    base = os.getenv("STATEFUL_TMP_ROOT", "/tmp")
    return os.path.join(base, game)


def get_test_base_path(game: str) -> str:
    return os.path.join(get_root_path(game), "tests")


def _parse_s3_uri(source: str) -> tuple[str, str]:
    parsed = urlparse(source)
    bucket = parsed.netloc
    key = parsed.path.lstrip("/")
    if not bucket or not key:
        raise ValueError(f"Invalid S3 source URI: {source}")
    return bucket, key


def build_source_fingerprint(source: str, *, s3_client: Any = None) -> str:
    if source.startswith("s3://"):
        bucket, key = _parse_s3_uri(source)
        client = s3_client or boto3.client("s3")
        resp = client.head_object(Bucket=bucket, Key=key)
        etag = (resp.get("ETag") or "").strip('"')
        size = resp.get("ContentLength", 0)
        lm = resp.get("LastModified")
        lm_token = lm.isoformat() if hasattr(lm, "isoformat") else str(lm or "")
        return f"{source}|etag={etag}|size={size}|lm={lm_token}"
    if os.path.exists(source):
        st = os.stat(source)
        return f"local:{source}|size={st.st_size}|mtime={st.st_mtime}"
    return source


def _safe_extract_zip(archive_path: Path, dest_dir: Path) -> None:
    resolved_dest = dest_dir.resolve()
    with zipfile.ZipFile(archive_path, "r") as zf:
        members = [m for m in zf.infolist() if m.filename]
        non_dir_parts = [
            m.filename.split("/", 1)[0]
            for m in members
            if not m.is_dir() and "/" in m.filename
        ]
        # Strip a single wrapper folder when present (GitHub/S3 archive convention).
        strip_prefix = ""
        top_entries = {m.filename.split("/", 1)[0] for m in members}
        if len(top_entries) == 1 and non_dir_parts:
            only_top = next(iter(top_entries))
            if only_top not in {"tests", "helper", ".", ".."}:
                strip_prefix = f"{only_top}/"

        for member in members:
            rel_name = member.filename
            if strip_prefix and rel_name.startswith(strip_prefix):
                rel_name = rel_name[len(strip_prefix) :]
            if not rel_name or rel_name.endswith("/"):
                continue
            target = (resolved_dest / rel_name).resolve()
            if not str(target).startswith(str(resolved_dest) + os.sep):
                raise ValueError(f"Unsafe zip path outside target dir: {member.filename}")
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(member, "r") as src, open(target, "wb") as dst:
                shutil.copyfileobj(src, dst)


def get_tests(
    game: str,
    *,
    game_source_repo: Optional[GameSourceRepository] = None,
    s3_client: Any = None,
) -> str:
    """Download and cache game test repository under /tmp/{game}."""
    root_dir = Path(get_root_path(game))
    tests_dir = Path(get_test_base_path(game)) / game

    repo = game_source_repo or GameSourceRepository()
    source = repo.get(game)
    if not source:
        if tests_dir.exists():
            return str(root_dir)
        raise FileNotFoundError(f"No GameSourceTable entry configured for '{game}'")

    fingerprint = build_source_fingerprint(source, s3_client=s3_client)
    marker_file = Path(f"{root_dir}_source.txt")
    if (
        root_dir.exists()
        and tests_dir.exists()
        and marker_file.exists()
        and marker_file.read_text(encoding="utf-8").strip() == fingerprint
    ):
        return str(root_dir)

    archive_path = Path(f"{root_dir}_source.zip")
    archive_path.parent.mkdir(parents=True, exist_ok=True)
    if source.startswith("s3://"):
        bucket, key = _parse_s3_uri(source)
        client = s3_client or boto3.client("s3")
        client.download_file(bucket, key, str(archive_path))
    elif os.path.exists(source):
        shutil.copyfile(source, archive_path)
    else:
        raise ValueError(f"Unsupported game source URI: {source}")

    if root_dir.exists():
        shutil.rmtree(root_dir)
    root_dir.mkdir(parents=True, exist_ok=True)
    _safe_extract_zip(archive_path, root_dir)
    marker_file.write_text(fingerprint, encoding="utf-8")
    return str(root_dir)


def get_tasks(
    game: str,
    *,
    game_source_repo: Optional[GameSourceRepository] = None,
    s3_client: Any = None,
) -> List[str]:
    """Return sorted task IDs discovered under /tmp/{game}/tests/{game}."""
    get_tests(game, game_source_repo=game_source_repo, s3_client=s3_client)
    game_dir = Path(get_test_base_path(game)) / game
    if not game_dir.exists():
        return []
    tasks: List[str] = []
    for entry in sorted(game_dir.iterdir(), key=lambda p: p.name):
        if not entry.is_dir():
            continue
        if entry.name.startswith(".") or entry.name.startswith("__") or entry.name == "99_test_template":
            continue
        if (entry / "session.json").exists() and (entry / "instruction.md").exists():
            tasks.append(entry.name)
    return tasks


def run_phase_pytest(
    test_phase: GamePhrase | str,
    game: str,
    task_id: str,
    *,
    child_env: Dict[str, str],
    timeout_seconds: Optional[int] = None,
    report_path: str = "/tmp/report.html",
    game_source_repo: Optional[GameSourceRepository] = None,
    s3_client: Any = None,
) -> TestResult:
    """Execute one pytest phase file in a clean Account-B-scoped subprocess."""
    if isinstance(test_phase, str):
        try:
            test_phase = GamePhrase(test_phase)
        except ValueError:
            logger.error("Invalid test phase: %s", test_phase)
            return TestResult.USAGE_ERROR

    get_tests(game, game_source_repo=game_source_repo, s3_client=s3_client)
    root_dir = get_root_path(game)
    test_file = os.path.join(
        get_test_base_path(game), game, task_id, f"test_{MAPPING[test_phase]}.py"
    )
    if not os.path.exists(test_file):
        return TestResult.NO_TESTS_COLLECTED

    timeout = timeout_seconds if timeout_seconds is not None else DEFAULT_PYTEST_TIMEOUT_SECONDS
    cmd = [
        sys.executable,
        "-m",
        "pytest",
        "-p",
        "no:cacheprovider",
        "-o",
        "cache_dir=/tmp/pytest_cache",
        f"--rootdir={root_dir}",
        "--import-mode=importlib",
        f"--html={report_path}",
        "--self-contained-html",
        "-x",
        test_file,
    ]
    try:
        completed = subprocess.run(
            cmd,
            env=child_env,
            cwd=root_dir,
            timeout=timeout,
            capture_output=True,
            text=True,
            check=False,
        )
    except subprocess.TimeoutExpired:
        logger.warning("pytest timed out after %ss for %s/%s/%s", timeout, game, task_id, test_phase.value)
        return TestResult.TIME_OUT

    if completed.returncode != 0:
        logger.info(
            "pytest exited %s for %s/%s/%s: %s",
            completed.returncode,
            game,
            task_id,
            test_phase.value,
            (completed.stdout + "\n" + completed.stderr)[-1200:],
        )
    try:
        return TestResult(completed.returncode)
    except ValueError:
        return TestResult.INTERNAL_ERROR

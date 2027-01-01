from pathlib import Path

import pytest

from scripts.ci_test_shard import SLOW, in_shard, parse_shard
from scripts.classify_pr_changes import is_backend_path, is_mobile_app_path, is_web_next_path


ROOT = Path(__file__).resolve().parents[1]


def test_ci_validates_mobile_app_directory_when_touched():
    workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "needs.classify.outputs.mobile_app_changed == 'true'" in workflow
    assert "working-directory: mobile" in workflow
    assert "npm run typecheck" in workflow
    assert "npx expo-doctor" in workflow


def test_delivery_contract_requires_merge_completion():
    contract = (ROOT / "AGENTS.md").read_text(encoding="utf-8")
    assert "latest `origin/main`" in contract
    assert "Enable auto-merge" in contract
    assert "final merge SHA" in contract
    assert "missing local browser connection" in contract


def test_ci_has_no_streamlit_browser_job():
    workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "streamlit" not in workflow.lower()
    assert "_stcore" not in workflow
    assert "app.py" not in workflow


def test_change_classifier_recognizes_mobile_and_web_next_paths():
    assert is_mobile_app_path("mobile/src/App.tsx")
    assert is_web_next_path("web-next/src/app/page.tsx")
    assert not is_mobile_app_path("services/mobile_api_service.py")


def test_auto_merge_runs_only_from_trusted_completed_workflow():
    workflow = (ROOT / ".github" / "workflows" / "auto-merge.yml").read_text(encoding="utf-8")
    assert "workflow_run:" in workflow
    assert 'workflows: ["Delivery Validation"]' in workflow
    assert "human-approval-required" in workflow
    assert 'gh pr merge "$pr_number" --repo "$REPOSITORY" --merge' in workflow
    assert "workflow_run.conclusion == 'success'" in workflow


def test_backend_classifier_skips_only_ui_and_docs():
    assert not is_backend_path("web-next/src/app/page.tsx")
    assert not is_backend_path("mobile/src/screens/HomeScreen.tsx")
    assert not is_backend_path("docs/anything.md")
    assert not is_backend_path("README.md")
    # Anything else, including CI, scripts, tests and unknown paths, must run the full Python suite.
    for path in (
        "services/mobile_api_service.py",
        "modules/rankings.py",
        ".github/workflows/ci.yml",
        "scripts/classify_pr_changes.py",
        "tests/test_x.py",
        "requirements.txt",
        "data/players.db",
        "supabase/functions/x/index.ts",
        "something/unknown.txt",
    ):
        assert is_backend_path(path), path


def test_ci_scopes_full_python_suite_but_never_on_main_pushes():
    workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "backend_changed: ${{ steps.classify.outputs.backend_changed }}" in workflow
    assert "github.event_name != 'pull_request' || needs.classify.outputs.backend_changed != 'false'" in workflow
    assert "github.event_name == 'pull_request' && needs.classify.outputs.backend_changed == 'false'" in workflow
    assert "python -m pytest -q -n auto --dist worksteal $(grep -rlE" in workflow


def test_suite_is_split_so_every_test_runs_on_exactly_one_machine():
    workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    total = 8
    assert f"shard: [{', '.join(str(i) for i in range(1, total + 1))}]" in workflow
    assert "PYTEST_SHARD: ${{ matrix.shard }}/" + str(total) in workflow
    ids = [f"tests/test_x.py::test_{n}[case-{n % 7}]" for n in range(4000)]
    for nodeid in ids:
        assert sum(in_shard(nodeid, i, total) for i in range(1, total + 1)) == 1
    sizes = [sum(in_shard(nodeid, i, total) for nodeid in ids) for i in range(1, total + 1)]
    assert max(sizes) < 1.25 * min(sizes)
    assert parse_shard(None) is None and parse_shard("") is None and parse_shard("2/4") == (2, 4)
    for bad in ("0/4", "5/4", "x", "2", "2/"):
        with pytest.raises(ValueError):
            parse_shard(bad)


def test_slow_tests_are_dealt_out_evenly_and_still_exist():
    held = [[nodeid for nodeid in SLOW if in_shard(nodeid, i, 8)] for i in range(1, 9)]
    assert sorted(nodeid for shard in held for nodeid in shard) == sorted(SLOW) and len(set(SLOW)) == len(SLOW)
    assert max(map(len, held)) - min(map(len, held)) <= 1
    for nodeid in SLOW:  # a renamed test would quietly fall back to the hash
        path, _, name = nodeid.partition("::")
        assert f"def {name}(" in (ROOT / path).read_text(encoding="utf-8"), nodeid


def test_the_test_check_is_green_only_when_every_shard_passed():
    workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    gate = workflow.split("\n  test:\n", 1)[1].split("\n  billing-edge-functions:", 1)[0]
    assert "needs: test-shard" in gate and "if: always()" in gate
    assert 'test "$SHARDS" = "success"' in gate


def test_newer_pull_request_runs_replace_older_ones_but_main_is_never_cancelled():
    workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "github.event.pull_request.number || github.run_id" in workflow
    assert "cancel-in-progress: ${{ github.event_name == 'pull_request' }}" in workflow


def _workflows():
    return sorted((ROOT / ".github" / "workflows").glob("*.yml"))


def test_every_action_is_pinned_to_a_full_commit_sha():
    import re

    for path in _workflows():
        for line in path.read_text(encoding="utf-8").splitlines():
            match = re.match(r"\s*-?\s*uses:\s*(\S+)", line)
            if match and not match.group(1).startswith("./"):
                assert re.search(r"@[0-9a-f]{40}$", match.group(1)), f"{path.name}: {line.strip()}"
                assert "#" in line, f"{path.name}: pin needs a version comment: {line.strip()}"


def test_release_workflows_declare_least_privilege_permissions():
    for name in ("ios-release.yml", "android-release.yml"):
        text = (ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8")
        assert "\npermissions:\n  contents: read\n" in text, name


def test_auto_deploy_never_interpolates_secrets_into_shell():
    text = (ROOT / ".github" / "workflows" / "auto-deploy.yml").read_text(encoding="utf-8")
    for line in text.splitlines():
        if "secrets." in line:
            assert line.strip().startswith(("FGL_RELEASER_", "#")), line


def test_auto_merge_skips_fork_pull_requests_but_keeps_the_same_repo_path():
    text = (ROOT / ".github" / "workflows" / "auto-merge.yml").read_text(encoding="utf-8")
    assert "github.event.workflow_run.head_repository.full_name == github.repository" in text
    assert "github.event.workflow_run.event == 'pull_request'" in text
    assert "workflow_run.conclusion == 'success'" in text
    assert "--match-head-commit" in text


def test_dockerignore_excludes_env_files_at_any_depth():
    lines = (ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines()
    assert "**/.env" in lines and "**/.env.*" in lines
    assert "!.env.example" in lines


def test_release_workflows_never_interpolate_secrets_into_run_scripts():
    for name in ("ios-release.yml", "android-release.yml"):
        lines = (ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8").splitlines()
        in_run = False
        run_indent = 0
        for line in lines:
            stripped = line.strip()
            indent = len(line) - len(line.lstrip())
            if in_run and stripped and indent <= run_indent:
                in_run = False
            if not in_run and stripped.lstrip("- ").startswith("run:"):
                run_indent = indent
                in_run = True
                assert "${{ secrets." not in line, (name, line)
                continue
            if in_run:
                assert "${{ secrets." not in line, (name, line)

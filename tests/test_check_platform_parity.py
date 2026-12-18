from scripts.check_platform_parity import decide


def test_web_only_change_warns():
    status, files = decide(["web-next/src/components/A.tsx"])
    assert status == "warn" and files == ["web-next/src/components/A.tsx"]


def test_mobile_only_change_warns():
    assert decide(["mobile/src/lib/x.ts"])[0] == "warn"


def test_both_sides_ok():
    assert decide(["web-next/src/lib/x.ts", "mobile/src/lib/x.ts"])[0] == "ok"


def test_ignored_paths_do_not_warn():
    paths = [
        "web-next/src/app/page.tsx",
        "web-next/src/lib/x.test.ts",
        "mobile/src/screens/S.tsx",
        "mobile/src/navigation/N.tsx",
        "docs/a.md",
        "web-next/package.json",
    ]
    assert decide(paths)[0] == "ok"


def test_label_and_body_opt_out():
    p = ["web-next/src/lib/x.ts"]
    assert decide(p, labels=["Platform-only"])[0] == "skipped"
    assert decide(p, body="hi\nPlatform-only: web admin tool")[0] == "skipped"
    assert decide(p, body="Platform-only:")[0] == "warn"


def test_one_sided_shared_change_blocks_with_files_listed():
    status, files = decide(["web-next/src/components/A.tsx", "web-next/src/lib/b.ts", "docs/x.md"])
    assert status == "warn" and files == ["web-next/src/components/A.tsx", "web-next/src/lib/b.ts"]


def test_data_only_change_passes():
    assert decide(["data/player_id_map.json", "data/players.db", ".github/workflows/x.yml"]) == ("ok", [])


def test_two_sided_context_change_passes():
    assert decide(["web-next/src/context/A.tsx", "mobile/src/context/A.tsx"])[0] == "ok"


def test_label_opt_out_case_insensitive_and_other_labels_do_not():
    p = ["mobile/src/components/X.tsx"]
    assert decide(p, labels=["PLATFORM-ONLY"])[0] == "skipped"
    assert decide(p, labels=["bug"])[0] == "warn"


def _repo_with_one_sided_change(tmp_path):
    import subprocess
    run = lambda *a: subprocess.run(a, cwd=tmp_path, check=True, capture_output=True)
    run("git", "init", "-q")
    run("git", "config", "user.email", "t@t")
    run("git", "config", "user.name", "t")
    (tmp_path / "README").write_text("x")
    run("git", "add", "-A"); run("git", "commit", "-qm", "base"); run("git", "tag", "base")
    f = tmp_path / "web-next/src/lib/x.ts"
    f.parent.mkdir(parents=True)
    f.write_text("export {}")
    run("git", "add", "-A"); run("git", "commit", "-qm", "web only")


def test_cli_exits_nonzero_and_names_both_opt_outs(tmp_path):
    import os, subprocess, sys
    _repo_with_one_sided_change(tmp_path)
    script = os.path.abspath("scripts/check_platform_parity.py")
    env = {**os.environ, "PR_LABELS": "", "PR_BODY": ""}
    r = subprocess.run([sys.executable, script, "--base", "base"], cwd=tmp_path,
                       capture_output=True, text=True, env=env)
    assert r.returncode == 1
    assert "web-next/src/lib/x.ts" in r.stdout
    assert "`platform-only` label" in r.stdout and "Platform-only: <reason>" in r.stdout
    assert subprocess.run([sys.executable, script, "--base", "base", "--warn"], cwd=tmp_path,
                          capture_output=True, text=True, env=env).returncode == 0
    env["PR_BODY"] = "Platform-only: web admin"
    assert subprocess.run([sys.executable, script, "--base", "base"], cwd=tmp_path,
                          capture_output=True, text=True, env=env).returncode == 0

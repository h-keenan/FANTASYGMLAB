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

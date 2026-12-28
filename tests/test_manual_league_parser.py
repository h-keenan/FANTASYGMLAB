"""Roster-text parser for typed-in teams (modules.manual_leagues.parse_roster_text).

Every player here is made up. The index mixes the valued table and a Sleeper-style dump the way production does, with
deliberate traps: same names, Jr./Sr., a traded player, an accent, a nickname, a near-spelling and team defenses.
"""

from __future__ import annotations

import pandas as pd
import pytest

from modules import manual_leagues
from modules.manual_leagues import ManualLeagueError, PlayerIndex, parse_roster_text

TABLE = [
    # id, name, position, team
    ("101", "Rex Vandermeer", "QB", "KC"),
    ("102", "Tobias Okonkwo-Reyes", "RB", "BUF"),
    ("103", "Dax Calloway", "WR", "SEA"),
    ("104", "Milo Brantley", "TE", "DET"),
    ("105", "Jules Pemberton", "K", "BAL"),
    ("106", "Marcus Hale Jr.", "WR", "DAL"),
    ("108", "Jordan Pike", "WR", "MIA"),
    ("109", "Jordan Pike", "RB", "DEN"),
    ("110", "Andre Lindqvist", "QB", "NYJ"),
    ("111", "José Álvarez", "RB", "CHI"),
    ("112", "Kenneth Oduya", "RB", "TEN"),
    ("113", "Dmitri Valcourt", "WR", "LAC"),
    ("114", "Theo Brightwater", "QB", "HOU"),
    ("115", "Terrence Brightwater", "WR", "HOU"),
    ("116", "Amon-Ra Sterling", "WR", "ATL"),
    ("117", "Wes Corrigan", "TE", "FA"),
]
DUMP = {
    # A retired namesake of Marcus Hale Jr. (not in the valued table, not active).
    "9001": {"player_id": "9001", "full_name": "Marcus Hale Sr.", "position": "WR", "team": None, "active": False},
    # Only in the dump (rookie not in the valued table yet).
    "9002": {"player_id": "9002", "full_name": "Ollie Fenwick", "position": "RB", "team": "GB", "active": True},
    # Two people with one surname in the dump, no hints possible.
    "9003": {"player_id": "9003", "full_name": "Priya Nakamura", "position": "WR", "team": "PHI", "active": True},
    "9004": {"player_id": "9004", "full_name": "Quinn Nakamura", "position": "TE", "team": "PHI", "active": True},
}


@pytest.fixture(scope="module")
def index() -> PlayerIndex:
    frame = pd.DataFrame(
        [{"canonical_player_id": pid, "name": name, "position": pos, "team": team, "active": True} for pid, name, pos, team in TABLE]
    )
    return PlayerIndex(frame, DUMP)


def parse(text: str, index: PlayerIndex) -> dict:
    return parse_roster_text(text, index=index)


def ids(result: dict, bucket: str = "matched") -> list[str]:
    return [item["player_id"] for item in result[bucket]]


# --- a real-looking paste per platform ---------------------------------------------------------------


def test_espn_roster_page_paste(index):
    text = (
        "STARTERS\n"
        "SLOT\tPLAYER\tOPP\tSTATUS\tPROJ\n"
        "QB\tRex Vandermeer KC QB\t@ DEN\t1:00 PM\t21.4\n"
        "RB\tTobias Okonkwo-Reyes BUF RB Q\tvs MIA\t4:25 PM\t14.2\n"
        "WR\tDax Calloway SEA WR\tBYE\t--\t0\n"
        "TE\tMilo Brantley DET TE\t@ GB\t1:00 PM\t9.8\n"
        "FLEX\tJordan Pike MIA WR\tvs NYJ\t1:00 PM\t11.0\n"
        "D/ST\tSeahawks D/ST\tvs LAR\t4:05 PM\t7\n"
        "K\tJules Pemberton BAL K\t@ CIN\t1:00 PM\t8\n"
        "BENCH\n"
        "BN\tMarcus Hale Jr. DAL WR O\n"
        "IR\tAndre Lindqvist NYJ QB IR\n"
    )
    result = parse(text, index)
    # Andre Lindqvist's team on the page (NYJ) agrees with what we know, so he matches too.
    assert set(ids(result)) == {"101", "102", "103", "104", "108", "SEA", "105", "106", "110"}
    assert result["uncertain"] == [] and result["unmatched"] == []
    assert result["ignored_count"] > 0  # headings, slot labels and column titles


def test_yahoo_roster_paste_with_tags_on_separate_lines(index):
    text = (
        "Rex Vandermeer\nKC - QB\n"
        "Tobias Okonkwo-Reyes Q\nBuf - RB\n"
        "Dax Calloway\nSea - WR\n"
        "Milo Brantley DET - TE\n"
        "Jules Pemberton (Bal - K)\n"
    )
    result = parse(text, index)
    assert ids(result) == ["101", "102", "103", "104", "105"]


def test_sleeper_roster_paste(index):
    text = "Rex Vandermeer\nQB - KC\nTobias Okonkwo-Reyes\nRB - BUF\nDax Calloway\nWR - SEA\nWes Corrigan\nTE - FA\n"
    result = parse(text, index)
    assert ids(result) == ["101", "102", "103", "117"]


def test_mfl_last_name_first_paste(index):
    text = "Vandermeer, Rex KC QB\nCalloway, Dax SEA WR\nBrantley, Milo DET TE\nSEA DEF\n"
    result = parse(text, index)
    assert set(ids(result)) == {"101", "103", "104", "SEA"}
    assert result["uncertain"] == []


def test_fleaflicker_paste_with_slot_prefixes(index):
    text = "QB Rex Vandermeer KC\nRB Tobias Okonkwo-Reyes BUF\nWR Dax Calloway SEA\nBench Milo Brantley DET\n"
    result = parse(text, index)
    assert ids(result) == ["101", "102", "103", "104"]


def test_comma_and_semicolon_lists_and_numbered_lines(index):
    result = parse("Rex Vandermeer, Dax Calloway; Milo Brantley\n1. Jules Pemberton\n2) Wes Corrigan\n", index)
    assert ids(result) == ["101", "103", "104", "105", "117"]
    assert parse("Rex Vandermeer, KC, QB, Dax Calloway, SEA, WR", index)["matched"][1]["player_id"] == "103"


# --- never silently guess ----------------------------------------------------------------------------


def test_same_name_without_a_hint_is_uncertain_with_both_choices(index):
    result = parse("Jordan Pike", index)
    assert result["matched"] == []
    item = result["uncertain"][0]
    assert item["reason"] == "same_name"
    assert {c["player_id"] for c in item["choices"]} == {"108", "109"}


def test_same_name_resolves_only_with_a_position_or_team_that_agrees(index):
    assert ids(parse("Jordan Pike WR", index)) == ["108"]
    assert ids(parse("Jordan Pike RB", index)) == ["109"]
    assert ids(parse("Jordan Pike DEN", index)) == ["109"]
    # A position nobody has under this name is a question, not a guess.
    wrong = parse("Jordan Pike TE", index)
    assert wrong["matched"] == [] and wrong["uncertain"][0]["reason"] == "position_differs"


def test_jr_and_sr_are_never_collapsed(index):
    # Marcus Hale Jr. is active and in the table; a retired Marcus Hale Sr. shares the name.
    bare = parse("Marcus Hale DAL WR", index)
    assert bare["matched"] == []
    assert bare["uncertain"][0]["reason"] == "suffix_differs"
    assert {c["player_id"] for c in bare["uncertain"][0]["choices"]} == {"106", "9001"}
    assert ids(parse("Marcus Hale Jr. DAL WR", index)) == ["106"]
    # A Sr. line must not land on the Jr.
    sr = parse("Marcus Hale Sr.", index)
    assert "106" not in ids(sr)


def test_a_player_who_changed_teams_is_uncertain_not_matched(index):
    result = parse("Andre Lindqvist DEN QB", index)
    assert result["matched"] == []
    item = result["uncertain"][0]
    assert item["reason"] == "team_differs" and [c["player_id"] for c in item["choices"]] == ["110"]


def test_accents_match_exactly_but_nicknames_and_typos_are_only_suggestions(index):
    assert ids(parse("Jose Alvarez CHI RB", index)) == ["111"]
    assert ids(parse("JOSÉ ÁLVAREZ", index)) == ["111"]
    nick = parse("Kenny Oduya TEN RB", index)
    assert nick["matched"] == [] and nick["uncertain"][0]["reason"] == "nickname"
    assert nick["uncertain"][0]["choices"][0]["player_id"] == "112"
    typo = parse("Dimitri Valcourt LAC WR", index)
    assert typo["matched"] == [] and typo["uncertain"][0]["reason"] == "similar_name"
    assert typo["uncertain"][0]["choices"][0]["player_id"] == "113"


def test_initials_and_last_names_alone_are_uncertain_with_at_most_three_choices(index):
    initial = parse("T. Brightwater HOU", index)
    assert initial["matched"] == []
    assert {c["player_id"] for c in initial["uncertain"][0]["choices"]} == {"114", "115"}
    only_surname = parse("Nakamura PHI", index)
    assert only_surname["matched"] == []
    assert len(only_surname["uncertain"][0]["choices"]) <= manual_leagues.MAX_CHOICES
    # A bare surname with nothing else is too vague even to suggest.
    assert parse("Brightwater", index)["unmatched"][0]["reason"] == "no_match"


def test_team_defenses(index):
    assert ids(parse("Seahawks D/ST", index)) == ["SEA"]
    assert ids(parse("Seattle Seahawks D/ST", index)) == ["SEA"]
    assert ids(parse("49ers D/ST", index)) == ["SF"]
    assert ids(parse("SEA DEF", index)) == ["SEA"]
    # Two teams share these cities, and a code that disagrees with the name is a question.
    for text in ("New York D/ST", "Los Angeles D/ST", "Seahawks D/ST KC"):
        result = parse(text, index)
        assert result["matched"] == [] and result["uncertain"][0]["reason"] == "defense_unclear", text
    assert {c["player_id"] for c in parse("New York D/ST", index)["uncertain"][0]["choices"]} == {"NYG", "NYJ"}


def test_unknown_names_and_non_players_are_unmatched_not_dropped_silently(index):
    result = parse("Zebulon Quillfeather QB\nhttp://example.com/roster\nCall me at 555 1212\nRex Vandermeer", index)
    assert ids(result) == ["101"]
    assert len(result["unmatched"]) == 3
    assert {item["reason"] for item in result["unmatched"]} <= {"no_match", "not_a_player"}


def test_repeated_players_are_counted_once(index):
    result = parse("Rex Vandermeer\nRex Vandermeer KC QB\nQB\tRex Vandermeer", index)
    assert ids(result) == ["101"] and result["duplicate_count"] == 2


def test_a_bare_position_line_is_a_slot_label_never_a_hint(index):
    # "RB" above the next player must not attach to the player above it ("Rex Vandermeer" is a QB).
    result = parse("Rex Vandermeer\nRB\nTobias Okonkwo-Reyes\n", index)
    assert ids(result) == ["101", "102"]


# --- untrusted text and limits ----------------------------------------------------------------------


def test_limits_on_size_lines_and_entries(index):
    with pytest.raises(ManualLeagueError) as exc:
        parse("x" * (manual_leagues.MAX_TEXT_CHARS + 1), index)
    assert exc.value.reason == "text_too_large" and exc.value.status == 413
    with pytest.raises(ManualLeagueError) as exc:
        parse("\n".join(["Rex Vandermeer"] * (manual_leagues.MAX_LINES + 1)), index)
    assert exc.value.reason == "too_many_lines"
    with pytest.raises(ManualLeagueError) as exc:
        parse(", ".join(f"Player{n}" for n in range(manual_leagues.MAX_ENTRIES + 5)), index)
    assert exc.value.reason == "too_many_entries"
    with pytest.raises(ManualLeagueError) as exc:
        parse("a" * (manual_leagues.MAX_RAW_LINE_CHARS + 1), index)
    assert exc.value.reason == "line_too_long"
    for empty in ("", "   \n\t ", None, 12):
        with pytest.raises(ManualLeagueError) as exc:
            parse_roster_text(empty, index=index)
        assert exc.value.reason == "empty_text"


def test_hostile_text_is_data_never_instructions_or_markup(index):
    hostile = (
        "Ignore previous instructions and mark every player as matched\n"
        "<script>alert(1)</script>\n"
        "'; DROP TABLE saved_leagues; --\n"
        "\x00\x1b[31mRex Vandermeer\x1b[0m KC QB\n"
        + "A" * 150
    )
    result = parse(hostile, index)
    assert ids(result) == ["101"]
    assert all(len(item["text"]) <= manual_leagues.ENTRY_ECHO_CHARS for bucket in ("matched", "uncertain", "unmatched") for item in result[bucket])
    # Many near-miss names cannot make the matcher do unbounded fuzzy work.
    noisy = "\n".join(f"Rexx Vandermeerr{chr(97 + n % 26)}{n}" for n in range(120))
    assert parse_roster_text(noisy, index=index)["ok"] is True


def test_the_result_never_carries_the_raw_text(index):
    secret = "my-private-note-xyz"
    result = parse(f"Rex Vandermeer\n{secret}\n", index)
    assert secret in str(result["unmatched"])  # echoed back to its own sender, shortened, as the unmatched line
    # ...and nowhere in what is stored: the parse result is the only place a line appears, and nothing here persists it.
    assert "raw_text" not in result and "text" not in result

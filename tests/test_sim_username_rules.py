"""Usernames: the shape rules, the name filter on look-alikes, the reserved list and the suggestions (pure, no storage)."""

from __future__ import annotations

import pytest

from modules.sim import username_rules as rules

GOOD = [
    "Ann", "bob", "Zed", "mike_t", "Sam_Fan", "gridiron_gus", "TouchdownTom", "kicker99", "Qb_Queen", "waiver_wolf", "StartSit", "draft_day",
    "Pat_77", "sunday_funday", "bench_boss", "FlexKing", "red_zone", "hail_mary", "Tyler", "ace_of_spades", "jordan_k", "Mia_J", "Leo_the_Lion",
    "dynasty_dan", "Rookie_Rick", "trade_fan", "Coach_Carl", "blitz_bob", "pigskin_pete", "Maple_Leaf", "Nova", "orbit_9", "river_run", "Skye_High",
    "tiny_tim", "Big_Ben_7", "ghost_pepper", "Cleo", "Zoe_2", "ironclad", "Wren", "pixel_pat", "Delta_Dawn", "lucky7_lou", "mountain_man", "Olive",
    "quiet_storm", "Rex_R", "snowy_owl", "Tucker_T", "Una", "vivid_vic", "WAIVER_WIRE", "xander_x", "Yara_Y", "zippy_zoe", "a_b_c", "Abe",
    "glass_house", "classic_cat", "assist_andy", "Scunthorpe_FC", "grass_hopper", "Dickens_Fan", "Sussex_Sam", "Hancock_H", "cocktail_hour",
    "passion_play", "Essex_Ed", "bassist_ben", "Mike_Hunt_Jr",
]

SHAPE_BAD = [
    ("", "bad_type"), ("   ", "bad_type"), ("ab", "too_short"), ("a", "too_short"), ("abcdefghijklmnop", "too_long"), ("this_name_is_far_too_long", "too_long"),
    ("1abc", "bad_start"), ("_abc", "bad_start"), ("9lives", "bad_start"), ("abc_", "bad_underscore"), ("a__b", "bad_underscore"), ("ab__cd", "bad_underscore"),
    ("ab cd", "bad_characters"), ("ab-cd", "bad_characters"), ("ab.cd", "bad_characters"), ("@abc", "bad_characters"), ("ab!c", "bad_characters"),
    ("cafés", "bad_characters"), ("naïve", "bad_characters"), ("аbc", "bad_characters"), ("abc​", "bad_characters"), ("ab\tc", "bad_characters"),
    ("a/b/c", "bad_characters"), ("na\nme", "bad_characters"), ("a%20bc", "bad_characters"), ("<b>x</b>", "bad_characters"), ("x=1;--", "bad_characters"),
    (None, "bad_type"), (123, "bad_type"), (["abc"], "bad_type"),
]

# Refused as not_allowed: the name filter (also spelled with look-alikes, digits or underscores) and the reserved list (also look-alikes and variants).
REFUSED = [
    "admin", "Admin", "ADMIN", "adm1n", "4dmin", "admin_", "admin1", "admin_99", "the_admin", "real_admin", "admins", "administrator", "adm1nistrator",
    "support", "supp0rt", "Support_Team", "moderator", "m0derator", "mod", "official", "0fficial", "staff", "st4ff",
    "help", "he1p", "fantasydesk", "fantasy_desk", "Fantasy_Desk", "fantasyd3sk", "FantasyGMLab", "fantasy_gm_lab", "fantasygm", "dynasty_gm",
    "commissioner", "Commissioner_B", "c0mmissioner", "commish", "ai_gm", "AI_GM", "a1_gm", "aigm", "nfl", "NFL", "n_f_l", "nfl_official", "nflofficial",
    "system", "syst3m", "root", "owner", "founder", "security", "chiefs", "Chiefs", "ch1efs", "patriots", "49ers", "fortyniners", "dallas_cowboys",
    "dallascowboys", "espn", "sleeper", "real_support", "official_nfl", "player", "guest", "anonymous", "null", "undefined",
    "fuck", "f_u_c_k", "fu_ck_you", "sh1t", "sh_it", "bitch", "b1tch", "b_i_t_c_h", "n1gger", "nigg3r", "p0rn", "porn_star", "s3x", "sex_y", "sexy_sam",
    "n4zi", "nazi_fan", "hitler", "h1tler", "kkk", "k_k_k", "rapist", "r4pist", "pedo", "p3do", "cunt", "c_u_n_t", "wh0re", "slut", "sl_ut", "d1ck", "dick_pic",
    "retard", "r3tard", "f4ggot", "faggot_x", "tits", "t1ts", "kys", "k_y_s",
]


@pytest.mark.parametrize("name", GOOD)
def test_good_names_pass_and_keep_their_capitals(name):
    assert rules.validate(name) == (name, ""), name


@pytest.mark.parametrize("name,reason", SHAPE_BAD)
def test_bad_shapes_say_why(name, reason):
    assert rules.validate(name) == ("", reason)


@pytest.mark.parametrize("name", REFUSED)
def test_filtered_and_reserved_names_and_their_look_alikes_are_refused_without_saying_which(name):
    out = rules.validate(name)
    assert out == ("", "not_allowed") or out[1] in ("too_short", "bad_underscore", "bad_start"), (name, out)
    assert rules.MESSAGES["not_allowed"] == "That name can't be used. Please pick another."


def test_the_tables_are_big_enough_and_the_pure_refusals_are_all_not_allowed():
    assert len(GOOD) >= 60 and len(set(GOOD)) >= 60
    assert len(SHAPE_BAD) + len(REFUSED) >= 60
    not_allowed = [n for n in REFUSED if rules.validate(n) == ("", "not_allowed")]
    assert len(not_allowed) >= 100


def test_shape_checks_run_before_the_filter_so_a_short_bad_word_is_a_length_problem():
    assert rules.validate("fu") == ("", "too_short")


def test_uniqueness_ignores_case_and_keeps_what_was_typed():
    assert rules.fold("Mike_T") == rules.fold("mIKE_t") == "mike_t"
    assert rules.validate("  Mike_T ")[0] == "Mike_T"


def test_every_suggestion_word_pair_is_valid_lower_case_and_fits():
    names = [f"{a}_{n}" for a in rules.ADJECTIVES for n in rules.NOUNS]
    assert len(names) >= 900
    for name in names:
        assert rules.validate(name) == (name, ""), name
        assert name == name.lower() and len(name) <= rules.MAX_LEN


def test_candidates_are_distinct_and_valid():
    got = rules.candidates(12)
    assert len(got) == len(set(got)) == 12 and all(rules.validate(n) == (n, "") for n in got)


# Bad words stuck to other words (the team name filter only judges many of them as whole words), also in look-alike spellings.
GLUED_BAD = [
    "shithead", "sh1thead", "bigdick", "dickhead", "hitlerfan", "killjews", "kkkfan", "rapelover", "pedobear", "slutty", "cocksucker", "fuk_you",
    "fvckyou", "phuck", "fuckface", "shitshow", "dumbshit", "shitstain", "dickwad", "dickface", "bigcock", "cockhead", "cockring", "huge_cock",
    "hitler_youth", "mini_hitler", "kkk_member", "rapeface", "rapebait", "rape_fan", "pedofan", "pedo_van", "slutface", "sluts_r_us", "cuntface",
    "fukboy", "fvck_off", "phuckyou", "phukyou", "f_vck", "analsex", "analking", "anal_king", "nazifan", "nazi_pig", "pornking", "gasjews",
    "killalljews", "d1ckhead", "shithe4d", "Sh1tHead", "BigD1ck", "FvckYou", "PhUck", "dumb_shit1", "c0cksucker",
]
ORDINARY = [
    "peacock", "Hancock_H", "hitchcock", "dickens", "Dickson_D", "dickerson", "grape_soda", "draper", "scrape_it", "therapist", "torpedo", "apex_fan",
    "canal_st", "analyst_al", "shiitake", "Scunthorpe", "Cockney_K", "cocktail_hr", "cockpit_pete", "Dickey_D", "benedick", "drape_king", "trapeze_tom",
    "grapevine", "serape_sam", "pedometer_p", "Fukuoka_F", "Fukui_K", "Shiitake_S", "Slutsky_S", "Nazir_N", "Nazario", "Hanalei_H", "banal_ben",
    "analog_al", "Canalside", "Ana_Lopez", "Dana_Lynn", "Danalee", "Roddick_R", "Dickinson_D", "grapes_run", "skyscraper", "therapy_t", "Phuket_P",
    "Shuttlecock", "Woodcock_W", "Wilcock_W", "cockatoo_c", "cockroach_k", "cocker_dog", "Drapery_D", "Scraper_S", "rapper_rob", "Rapids_Fan",
    "ripe_pear", "Pedro_P", "Speedo_S", "Titan_Tom", "Kansas_Fan", "classic_ken", "Sussex_S", "Hitch_Hiker", "Hitchens_H",
    "Cockburn_C", "Analytics_A", "Analysis_A", "Fukuda_F", "Nazim_N", "Mishit_M", "Dickman_D", "pass_rusher", "grape_ape", "paper_plane",
]


@pytest.mark.parametrize("name", GLUED_BAD)
def test_bad_words_glued_to_other_words_or_spelled_with_look_alikes_are_refused(name):
    assert rules.validate(name) == ("", "not_allowed"), name


@pytest.mark.parametrize("name", ORDINARY)
def test_ordinary_names_with_a_tricky_part_still_pass(name):
    assert rules.validate(name) == (name, ""), name


def test_the_glued_tables_are_big_enough():
    assert len(set(GLUED_BAD)) >= 40 and len(set(ORDINARY)) >= 60


@pytest.mark.parametrize("name", ["theme", "newsteam", "Theme_Park", "themed", "thehelper", "myhelp", "usnews", "thenfl", "teamwork", "newsroom", "appleseed"])
def test_an_affix_is_only_taken_off_at_a_joint_or_when_stuck_to_a_long_reserved_word(name):
    assert rules.validate(name) == (name, ""), name


@pytest.mark.parametrize("name", ["xadmin", "theadmin", "adminteam", "the_admin", "TheAdmin", "Admin99", "Real_Support", "myadmin", "official_staff"])
def test_the_affix_rule_still_catches_dressed_up_reserved_names(name):
    assert rules.validate(name) == ("", "not_allowed"), name


def test_the_team_name_filter_itself_is_not_changed_by_the_username_rules():
    from modules.sim.names import name_allowed

    for text in ("Dickens United", "Hancock FC", "Peacock Squad"):
        assert name_allowed(text)

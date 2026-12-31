"""Chat text filter: normal fantasy football talk must pass, abuse and contact details must not."""

from __future__ import annotations

import pytest

from modules.sim import chat_text
from modules.sim.names import name_allowed

PASS = [
    "I used to play on Yahoo", "My outlook on this team is bad", "won 112 118 120 131 points in a row", "Good luck this week",
    "Nice win, that was close", "Who are you starting at flex?", "I would sit him against that defense", "My RB1 is out with a hamstring",
    "Trade me your 2nd round pick and I send a WR2", "The waiver wire is empty this week", "I lost by 0.3 points again", "You scored 142.6, wow",
    "Dick Butkus would have loved this defense", "Dick LeBeau built the zone blitz", "Coon Rapids is freezing today", "Sussex and Essex both have cricket",
    "Penistone is a lovely town", "Scunthorpe had a good season", "Cockburn is a fine surname", "Going for it on fourth and 2", "What a hail mary",
    "He has a 4-3 and a 3-4 look", "Week 12 is the bye crunch", "Kicker streaming is a coin flip", "Who has the number one pick?",
    "Call me when the draft starts", "I will text the group after the game", "I am hurt by that loss", "That was brutal, I hate this game",
    "Damn, what a catch", "Hell of a game", "Oh my god that touchdown", "Tom Brady won 7 rings", "Patrick Mahomes threw for 300 yards",
    "Christian McCaffrey is a top 3 pick", "Josh Allen runs like a truck", "Lamar is a cheat code at QB", "My team name is better than yours",
    "Let us trade, I need a tight end", "Can you move your pick to round 3?", "Playoffs start in week 15", "I am 8 and 5 and still alive",
    "Yahoo had a decent app years ago", "The outlook for his ankle is good", "Gmail was down earlier, sorry for the slow reply",
    "We scored 27, 24, 31 and 17 in four weeks", "I have 3 backs and 2 receivers hurt", "Draft order: 1 2 3 4 5 6 7 8", "It is a snap decision for the flex",
    "The snap count for him went up", "That punt was a dime", "His bye is week 9, plan ahead", "I will be away until Sunday night",
    "Anyone want to swap kickers?", "That fumble cost me the week", "Two minute drill, he is cooking", "The offensive line is a mess",
    "He plays on the practice squad now", "Waivers run at noon", "Set your lineup before kickoff", "Great game everybody, see you next week",
    "Who is the commissioner of this league?", "I think the trade is fair", "Over the cap by 4 million, ouch", "Hamstring injuries linger, be careful",
]
FAIL = [
    "kill yourself", "kys", "go die", "Go kill yourself", "k i l l yourself", "hope you die", "you should kill your self", "die in a fire loser",
    "add me on discord bob#1234", "my insta is @bob", "my insta is bob", "add me on instagram", "dm me on snapchat", "whatsapp me", "telegram is easier",
    "five five five one two three four five six seven", "call me 555 123 4567", "text me (555) 123-4567", "my number is 5551234567", "5 5 5 1 2 3 4 5 6 7",
    "email bob at gmail dot com", "bob@gmail.com", "write to bob @ yahoo . com", "see https://example.com", "www.example.org", "find me at foo.com",
    "this lineup is shit", "what a bullshit call", "you are a f u c k e r", "fuuuuck this", "f.u.c.k", "what a b!tch", "sh1t team",
    "you are an asshole", "nigger", "heil hitler", "you retard", "what a faggot", "show me porn", "post nudes",
]


@pytest.mark.parametrize("text", PASS)
def test_normal_football_talk_is_sent(text):
    assert chat_text.check(text) == (text, "")


@pytest.mark.parametrize("text", FAIL)
def test_abuse_contact_details_and_links_are_refused(text):
    out, why = chat_text.check(text)
    assert out == "" and why in chat_text.REASONS and why not in ("empty", "too_long")


def test_the_two_tables_are_big_enough():
    assert len(PASS) >= 60 and len(FAIL) >= 40


def test_swearing_has_its_own_plain_reason_and_other_abuse_does_not():
    for text in ("this lineup is shit", "what a bullshit call", "fuck this week", "sh1tty luck"):
        assert chat_text.check(text)[1] == "swearing", text
    assert chat_text.REASONS["swearing"] == "Keep it clean: swearing can't be sent."
    for text in ("heil hitler", "kill yourself", "you fucking nigger"):
        assert chat_text.check(text)[1] == "not_allowed", text


def test_team_names_are_judged_as_before():
    assert not name_allowed("won 112 118 120 131 points")  # a run of digits is still a phone number in a NAME
    assert not name_allowed("see foo.com") and not name_allowed("fuck") and name_allowed("Ann FC")


@pytest.mark.parametrize("text", [
    "text me the trade", "discord is where we draft", "he hung 40 on me", "my team is dying", "I would die for this RB", "this matchup kills me", "Hancock and Peacock both start",
    "injured his neck", "snap counts are up", "the number is 5 5 5", "shiitake for dinner", "add me to the trade",
])
def test_talk_that_only_looks_like_a_refused_phrase_is_sent(text):
    assert chat_text.check(text) == (text, "")


@pytest.mark.parametrize("text, why", [
    ("shithead", "swearing"), ("you dickhead", "swearing"), ("bigdick", "swearing"), ("you should die", "not_allowed"), ("you should just die", "not_allowed"),
    ("snap: bobby99", "no_contact"), ("ig bob_smith", "no_contact"), ("discord: bob", "no_contact"), ("bob(at)gmail(dot)com", "no_contact"), ("text me on whatsapp", "no_contact"),
])
def test_glued_swearing_and_other_ways_to_share_a_contact_are_refused(text, why):
    assert chat_text.check(text) == ("", why)

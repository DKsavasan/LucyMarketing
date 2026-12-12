from typing import Any

import pytest

from memory_service.models import TraitResult
from memory_service.recall import RecallQuery, RecallRows, audience_match, length_bucket, recall
from memory_service.settings import LearningRules

from .helpers import outcome, traits

RULES = LearningRules()


def ad(**changes: Any) -> dict[str, Any]:
    return {**traits(), "hook": "Hook", "goal": "sales", "audience": "Busy parents", **changes}


CONTRAST = {"other": ad(hookType="number", format="text")}


def run(rows: RecallRows, **query: Any) -> dict[str, TraitResult]:
    r = recall("demo", rows, RecallQuery(**query), RULES)
    return {f"{t.trait}={t.value}": t for t in [*r.winning, *r.losing]}


def test_winning_and_losing_traits() -> None:
    rows = RecallRows(
        ads={"a": ad(), "b": ad(), "c": ad(hookType="story"), "d": ad(hookType="story"), "e": ad(hookType="number")},
        outcomes=[outcome("a", 1.5), outcome("b", 1.3), outcome("c", 0.6), outcome("d", 0.7), outcome("e", 3.0)],
    )
    result = recall("demo", rows, RecallQuery(), RULES)
    assert result.ads_seen == 5
    winner = next(t for t in result.winning if t.trait == "hookType")
    assert (winner.value, winner.ads, winner.wins, winner.platforms) == ("question", 2, 2, ["meta"])
    assert 1.0 < winner.index < 1.4, "pulled towards average because there are only two ads"
    assert [t.value for t in result.losing if t.trait == "hookType"] == ["story"]
    assert not any(t.value == "number" for t in result.winning), "one ad is not a lesson, however good"
    assert [t.ad_id for t in result.top_ads] == ["e", "a", "b"]


def test_more_evidence_moves_further_from_average() -> None:
    def with_winners(count: int) -> dict[str, TraitResult]:
        ids = [str(i) for i in range(count)]
        return run(RecallRows(ads=CONTRAST | {i: ad() for i in ids}, outcomes=[outcome("other", 1), *(outcome(i, 1.5) for i in ids)]))

    few, many = with_winners(2), with_winners(20)
    assert 1.05 < few["hookType=question"].index < many["hookType=question"].index < 1.5


def test_a_trait_every_ad_shares_is_not_a_lesson() -> None:
    rows = RecallRows(
        ads={"a": ad(), "b": ad(), "c": ad(hookType="story")}, outcomes=[outcome("a", 1.6), outcome("b", 1.6), outcome("c", 1.2)]
    )
    assert set(run(rows)) == {"hookType=question"}


def test_thin_spend_teaches_nothing_and_the_newest_checkpoint_counts() -> None:
    thin = RecallRows(ads={"a": ad(), "b": ad()}, outcomes=[outcome("a", 2, enough=False), outcome("b", 2, enough=False)])
    assert run(thin) == {} and recall("demo", thin, RecallQuery(), RULES).ads_seen == 2
    revised = RecallRows(
        ads=CONTRAST | {"a": ad(), "b": ad()},
        outcomes=[
            outcome("other", 1),
            outcome("a", 2, day=3),
            outcome("a", 0.5, day=14),
            outcome("b", 2, day=3),
            outcome("b", 0.5, day=14),
            outcome("b", 9, day=1),
        ],
    )
    assert run(revised)["hookType=question"].index < 1


def test_results_closer_to_the_question_count_more() -> None:
    rows = RecallRows(
        ads=CONTRAST | {"a": ad(), "b": ad(), "c": ad(audience="Students", goal="leads"), "d": ad(audience="Students", goal="leads")},
        outcomes=[
            outcome("other", 1),
            outcome("a", 1.6),
            outcome("b", 1.6),
            outcome("c", 0.4, platform="x"),
            outcome("d", 0.4, platform="x"),
        ],
    )
    assert "hookType=question" not in run(rows)
    assert run(rows, audience="busy parents", platforms=["meta"], goal="sales")["hookType=question"].index > 1.05
    assert run(rows, audience="students", platforms=["x"], goal="leads")["hookType=question"].index < 0.95


def test_untried_only_counts_ads_that_ran() -> None:
    rows = RecallRows(
        ads={"a": ad(), "never-ran": ad(hookType="story", format="video", lengthSeconds=12)},
        published_ad_ids={"a"},
        frameworks={"pas", "aida"},
    )
    untried = {(u.trait, u.value) for u in recall("demo", rows, RecallQuery(), RULES).untried}
    assert {("hookType", "story"), ("format", "video"), ("framework", "aida"), ("hasPrice", "true"), ("length", "medium_video")} <= untried
    assert not {("hookType", "question"), ("framework", "pas"), ("hasPrice", "false"), ("length", "short_text")} & untried


def test_a_rule_the_user_switched_off_stays_off() -> None:
    rows = RecallRows(ads=CONTRAST | {"a": ad(), "b": ad()}, outcomes=[outcome("other", 1), outcome("a", 1.6), outcome("b", 1.6)])
    rule = {"text": "Questions win", "trait": "hookType", "value": "question", "platform": None, "audience": None, "adIds": ["a"]}
    assert "hookType=question" in run(rows)
    rows.insights = [("i1", {**rule, "enabled": False}, "2026-12-12")]
    assert "hookType=question" not in run(rows) and "format=image" in run(rows)
    assert recall("demo", rows, RecallQuery(), RULES).insights == []


def test_insights_for_other_platforms_are_left_out() -> None:
    def rule(platform: str | None) -> dict[str, Any]:
        return {"text": f"Rule for {platform}", "platform": platform, "audience": None, "adIds": [], "enabled": True}

    rows = RecallRows(insights=[("1", rule("x"), "2026-12-01"), ("2", rule(None), "2026-12-02"), ("3", rule("meta"), "2026-12-03")])
    assert [i.id for i in recall("demo", rows, RecallQuery(platforms=["meta"]), RULES).insights] == ["3", "2"]


def test_zero_spend_does_not_divide_by_zero() -> None:
    rows = RecallRows(ads={"a": ad(), "b": ad()}, outcomes=[outcome("a", 1.6, spend=0), outcome("b", 1.6, spend=0)])
    assert run(rows) == {}


@pytest.mark.parametrize(
    ("given", "bucket"),
    [({"lengthSeconds": 6}, "short_video"), ({"lengthSeconds": 20}, "medium_video"), ({"lengthSeconds": 31}, "long_video"), ({"wordCount": 12}, "short_text"), ({"wordCount": 51}, "long_text"), ({}, "short_text")],
)  # fmt: skip
def test_length_bucket(given: dict[str, Any], bucket: str) -> None:
    assert length_bucket(given, RULES) == bucket


def test_audience_match() -> None:
    assert (
        audience_match(None, "x") == 1 and audience_match("Parents", "Busy parents") == 1 and audience_match("Gamers", "Busy parents") == 0
    )

from typing import Any

from memory_service.judge import grade, trust
from memory_service.settings import LearningRules

from .helpers import judged, outcome

RULES = LearningRules()


def score(target: str, rank: int, value: float, *, round: int = 1, study: str = "s1", target_type: str = "ad") -> dict[str, Any]:
    return {**judged(target, rank, value, target_type), "round": round, "studyId": study}


def ads(**groups: str) -> dict[str, dict[str, Any]]:
    return {ad: {"groupId": group, "conceptId": f"c-{ad}"} for ad, group in groups.items()}


def test_trust_starts_neutral_and_is_never_certain() -> None:
    assert trust(0, 0, RULES) == 0.5
    assert 0.5 < trust(3, 3, RULES) < trust(300, 300, RULES) < 1
    assert 0 < trust(0, 300, RULES) < 0.5


def test_only_pairs_in_the_same_group_platform_and_with_enough_spend() -> None:
    result = grade(
        "food",
        ads(a="g1", b="g1", c="g2", d="g1"),
        [score("a", 1, 4), score("b", 2, 3), score("c", 1, 4), score("d", 3, 2)],
        [
            outcome("a", 1.2),
            outcome("b", 0.8),
            outcome("c", 0.1),
            outcome("d", 5, enough=False),
            outcome("a", 0.5, platform="x"),
            outcome("b", 0.9, platform="x"),
        ],
        RULES,
    )
    assert [(g.scope.platform, g.comparisons, g.match_rate) for g in result] == [("meta", 1, 1.0), ("x", 1, 0.0)]
    assert result[1].weight < 0.5 < result[0].weight


def test_rounds_are_graded_apart_and_concepts_stand_for_their_ads() -> None:
    result = grade(
        "food",
        ads(a="g", b="g"),
        [
            score("c-a", 1, 4, target_type="concept"),
            score("c-b", 2, 3, target_type="concept"),
            score("a", 2, 3, round=2),
            score("b", 1, 4, round=2),
        ],
        [outcome("a", 1.2), outcome("b", 0.8)],
        RULES,
    )
    assert [(g.scope.round, g.match_rate) for g in result] == [(1, 1.0), (2, 0.0)]


def test_compares_the_same_checkpoint_and_skips_ties() -> None:
    def rate(outcomes: list[dict[str, Any]], scores: list[dict[str, Any]] | None = None) -> tuple[int, float | None, float]:
        g = grade("food", ads(a="g", b="g"), scores or [score("a", 1, 4), score("b", 2, 3)], outcomes, RULES)[0]
        return g.comparisons, g.match_rate, g.weight

    assert rate([outcome("a", 1.2, day=3), outcome("b", 0.8, day=3), outcome("a", 0.1, day=7)])[:2] == (1, 1.0)
    assert rate([outcome("a", 1, day=3), outcome("b", 1, day=7)]) == (0, None, 0.5)
    assert rate([outcome("a", 1), outcome("b", 1)]) == (0, None, 0.5)
    # Ranks from different studies cannot be compared, so the scores decide.
    assert rate([outcome("a", 1.2), outcome("b", 0.8)], [score("a", 2, 4.5, study="s1"), score("b", 1, 3, study="s2")])[:2] == (1, 1.0)

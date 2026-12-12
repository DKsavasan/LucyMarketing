"""How often the panel's order matched the real order. Pure: the store passes the rows in."""

from collections import defaultdict
from dataclasses import dataclass
from itertools import combinations
from typing import Any

from .models import JudgeGrade, JudgeScope
from .settings import LearningRules

type Data = dict[str, Any]


@dataclass(frozen=True)
class _Prediction:
    study_id: str
    rank: int | None
    score: float

    def beats(self, other: "_Prediction") -> bool | None:
        """None when the panel saw no difference. Ranks only mean something inside one study."""
        if self.study_id == other.study_id and self.rank is not None and other.rank is not None and self.rank != other.rank:
            return self.rank < other.rank
        return None if self.score == other.score else self.score > other.score


def trust(matches: int, comparisons: int, rules: LearningRules) -> float:
    """Starts at 0.5 and moves with evidence. Always strictly between 0 and 1."""
    return (matches + rules.judge_prior_comparisons / 2) / (comparisons + rules.judge_prior_comparisons)


def grade(sector: str, ads: dict[str, Data], scores: list[Data], outcomes: list[Data], rules: LearningRules) -> list[JudgeGrade]:
    """`scores` must be oldest first, so a later study of the same target replaces an earlier one."""
    ads_of_concept: dict[str, list[str]] = defaultdict(list)
    for ad_id, ad in ads.items():
        ads_of_concept[ad.get("conceptId") or ""].append(ad_id)

    predictions: dict[int, dict[str, _Prediction]] = defaultdict(dict)
    for s in scores:
        targets = ads_of_concept[s["targetId"]] if s["targetType"] == "concept" else [s["targetId"]]
        for ad_id in targets:
            if ad_id in ads:
                predictions[s["round"]][ad_id] = _Prediction(s["studyId"], s.get("rank"), s["score"])

    real: dict[str, dict[str, dict[int, float]]] = defaultdict(lambda: defaultdict(dict))
    for o in outcomes:
        if o["enoughSpend"]:
            real[o["platform"]][o["adId"]][o["day"]] = o["index"]

    grades = []
    for round_number in sorted(predictions):
        for platform in sorted({o["platform"] for o in outcomes}):
            matches = comparisons = 0
            for a, b in combinations(sorted(predictions[round_number]), 2):
                if ads[a].get("groupId") != ads[b].get("groupId"):
                    continue
                days = real[platform][a].keys() & real[platform][b].keys()
                predicted = predictions[round_number][a].beats(predictions[round_number][b])
                if not days or predicted is None:
                    continue
                index_a, index_b = real[platform][a][max(days)], real[platform][b][max(days)]
                if index_a == index_b:
                    continue
                comparisons += 1
                matches += predicted == (index_a > index_b)
            grades.append(
                JudgeGrade(
                    scope=JudgeScope(sector=sector, platform=platform, round=round_number),
                    comparisons=comparisons,
                    match_rate=round(matches / comparisons, 4) if comparisons else None,
                    weight=round(trust(matches, comparisons, rules), 4),
                )
            )
    return grades

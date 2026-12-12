"""What worked before, worked out in Python from the outcomes on one branch. Pure: the store passes the rows in."""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from statistics import median
from typing import Any, get_args

from .models import AdFormat, Branch, HookType, RecalledInsight, RecallResponse, Style, TopAd, TraitResult, UntriedTrait
from .settings import LearningRules

type Data = dict[str, Any]

BOOLEAN_TRAITS = ("hasPerson", "hasPrice", "hasProof", "realProductPhoto", "concreteOffer")
LENGTHS = ("short_video", "medium_video", "long_video", "short_text", "medium_text", "long_text")
MAX_INSIGHTS, MAX_OBJECTIONS, MAX_PHRASES, MAX_TOP_ADS = 20, 10, 10, 5


@dataclass
class RecallQuery:
    audience: str | None = None
    platforms: Sequence[str] = ()
    goal: str | None = None


@dataclass
class RecallRows:
    """Everything recall needs, already limited to one brand."""

    ads: dict[str, Data] = field(default_factory=dict)
    outcomes: list[Data] = field(default_factory=list)
    published_ad_ids: set[str] = field(default_factory=set)
    insights: list[tuple[str, Data, str]] = field(default_factory=list)
    """id, data, createdAt"""
    objections: list[tuple[str, str]] = field(default_factory=list)
    """audience name, text"""
    phrases: list[tuple[str, str]] = field(default_factory=list)
    """ad id, text"""
    frameworks: set[str] = field(default_factory=set)


@dataclass
class _Evidence:
    ad_id: str
    platform: str
    index: float
    weight: float


def length_bucket(ad: Data, rules: LearningRules) -> str:
    seconds = ad.get("lengthSeconds")
    if seconds is not None:
        if seconds < rules.short_video_seconds:
            return "short_video"
        return "medium_video" if seconds <= rules.long_video_seconds else "long_video"
    words = ad.get("wordCount") or 0
    if words < rules.short_text_words:
        return "short_text"
    return "medium_text" if words <= rules.long_text_words else "long_text"


def traits_of(ad: Data, rules: LearningRules) -> dict[str, str]:
    traits = {k: str(ad[k]) for k in ("hookType", "format", "style", "framework") if ad.get(k)}
    traits.update({k: "true" if ad[k] else "false" for k in BOOLEAN_TRAITS if ad.get(k) is not None})
    traits["length"] = length_bucket(ad, rules)
    return traits


def audience_match(wanted: str | None, known: str | None) -> float:
    """0 to 1: how many of the words in the shorter name also appear in the other."""
    if not wanted:
        return 1.0
    a, b = set(wanted.casefold().split()), set((known or "").casefold().split())
    return len(a & b) / min(len(a), len(b)) if a and b else 0.0


def _latest_checkpoints(outcomes: Iterable[Data]) -> list[Data]:
    """The newest checkpoint per ad and platform that spent enough to mean something."""
    best: dict[tuple[str, str], Data] = {}
    for o in outcomes:
        key = (o["adId"], o["platform"])
        if o["enoughSpend"] and (key not in best or o["day"] > best[key]["day"]):
            best[key] = o
    return list(best.values())


def _blend(evidence: Iterable[_Evidence], prior: float) -> float:
    """Weighted average pulled towards 1 (the brand's own average) when there is little evidence."""
    items = list(evidence)
    return (sum(e.index * e.weight for e in items) + prior) / (sum(e.weight for e in items) + prior)


def _evidence(rows: RecallRows, query: RecallQuery, rules: LearningRules) -> list[_Evidence]:
    checkpoints = [o for o in _latest_checkpoints(rows.outcomes) if o["adId"] in rows.ads]
    typical_spend = median([o["spend"] for o in checkpoints]) if checkpoints else 0
    out = []
    for o in checkpoints:
        ad = rows.ads[o["adId"]]
        weight = o["spend"] / (o["spend"] + typical_spend) if o["spend"] > 0 else 0.0
        if not o["isFinal"]:
            weight *= rules.provisional_weight
        if query.platforms and o["platform"] not in query.platforms:
            weight *= rules.other_platform_weight
        if query.goal and ad.get("goal") != query.goal:
            weight *= rules.other_goal_weight
        weight *= rules.other_audience_weight + (1 - rules.other_audience_weight) * audience_match(query.audience, ad.get("audience"))
        out.append(_Evidence(o["adId"], o["platform"], o["index"], weight))
    return out


def _trait_results(rows: RecallRows, evidence: list[_Evidence], rules: LearningRules) -> list[TraitResult]:
    by_trait: dict[tuple[str, str], list[_Evidence]] = defaultdict(list)
    for e in evidence:
        for pair in traits_of(rows.ads[e.ad_id], rules).items():
            by_trait[pair].append(e)
    values_seen: dict[str, int] = defaultdict(int)
    for trait, _ in by_trait:
        values_seen[trait] += 1
    results = []
    for (trait, value), items in by_trait.items():
        if values_seen[trait] < 2:
            continue  # every ad had it, so nothing shows whether it helped
        per_ad: dict[str, list[_Evidence]] = defaultdict(list)
        for e in items:
            per_ad[e.ad_id].append(e)
        wins = sum(1 for ad in per_ad.values() if sum(e.index for e in ad) / len(ad) > 1)
        results.append(
            TraitResult(
                trait=trait,
                value=value,
                ads=len(per_ad),
                wins=wins,
                index=round(_blend(items, rules.prior_weight), 3),
                platforms=sorted({e.platform for e in items}),
            )
        )
    return results


def _untried(rows: RecallRows, rules: LearningRules) -> list[UntriedTrait]:
    ran = rows.published_ad_ids | {o["adId"] for o in rows.outcomes}
    tried = {pair for ad_id in ran if ad_id in rows.ads for pair in traits_of(rows.ads[ad_id], rules).items()}
    options: list[tuple[str, Iterable[str]]] = [
        ("hookType", get_args(HookType)),
        ("format", get_args(AdFormat)),
        ("style", get_args(Style)),
        ("framework", sorted(rows.frameworks)),
        *((name, ("true", "false")) for name in BOOLEAN_TRAITS),
        ("length", LENGTHS),
    ]
    return [UntriedTrait(trait=name, value=value) for name, values in options for value in values if (name, value) not in tried]


def _switched_off(insights: list[tuple[str, Data, str]]) -> set[tuple[str, str]]:
    """A rule the user switched off must not come back as a raw trait result."""
    pairs: dict[bool, set[tuple[str, str]]] = {True: set(), False: set()}
    for _, data, _ in insights:
        if data.get("trait") and data.get("value"):
            pairs[bool(data.get("enabled", True))].add((data["trait"], str(data["value"])))
    return pairs[False] - pairs[True]


def _ranked(texts: Iterable[tuple[str, float]], limit: int) -> list[str]:
    totals: dict[str, float] = defaultdict(float)
    for text, score in texts:
        totals[text] += score
    return [text for text, _ in sorted(totals.items(), key=lambda t: (-t[1], t[0]))[:limit]]


def recall(branch: Branch, rows: RecallRows, query: RecallQuery, rules: LearningRules) -> RecallResponse:
    evidence = _evidence(rows, query, rules)
    ignored = _switched_off(rows.insights)
    results = [r for r in _trait_results(rows, evidence, rules) if r.ads >= rules.min_ads and (r.trait, r.value) not in ignored]

    by_ad: dict[str, list[_Evidence]] = defaultdict(list)
    for e in evidence:
        by_ad[e.ad_id].append(e)
    ad_index = {ad_id: _blend(items, rules.prior_weight) for ad_id, items in by_ad.items()}
    top = sorted(((i, ad_id) for ad_id, i in ad_index.items() if i > 1), reverse=True)[:MAX_TOP_ADS]

    insights = [
        (id, data, created)
        for id, data, created in rows.insights
        if data.get("enabled", True) and (not query.platforms or not data.get("platform") or data["platform"] in query.platforms)
    ]
    insights.sort(key=lambda i: (audience_match(query.audience, i[1].get("audience")) if i[1].get("audience") else 1.0, i[2]), reverse=True)

    return RecallResponse(
        branch=branch,
        ads_seen=len({o["adId"] for o in rows.outcomes if o["adId"] in rows.ads}),
        winning=sorted((r for r in results if r.index >= 1 + rules.margin), key=lambda r: (-r.index, r.trait)),
        losing=sorted((r for r in results if r.index <= 1 - rules.margin), key=lambda r: (r.index, r.trait)),
        untried=_untried(rows, rules),
        insights=[
            RecalledInsight(id=id, text=data["text"], evidence=data.get("adIds") or [], created_at=created)
            for id, data, created in insights[:MAX_INSIGHTS]
        ],
        objections=_ranked(
            ((text, rules.other_audience_weight + audience_match(query.audience, audience)) for audience, text in rows.objections),
            MAX_OBJECTIONS,
        ),
        phrases=_ranked(((text, ad_index.get(ad_id, 1.0)) for ad_id, text in rows.phrases if ad_index.get(ad_id, 1.0) >= 1), MAX_PHRASES),
        top_ads=[TopAd(ad_id=ad_id, hook=rows.ads[ad_id].get("hook") or "", index=round(i, 3)) for i, ad_id in top],
    )

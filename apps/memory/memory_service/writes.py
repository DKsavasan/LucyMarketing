"""Turns each payload into nodes and edges. Pure: nothing here talks to the database.

Every statement is an upsert, so re-sending a lesson updates it instead of duplicating it. TuringDB lets MERGE see nodes
created earlier in the same change, which is what allows one payload to land as one commit.
"""

import hashlib
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any

from .models import (
    BrandPayload,
    BroxRunPayload,
    EditPayload,
    InsightPayload,
    JudgeGrade,
    LineagePayload,
    OutcomePayload,
    Payload,
    PlatformAdPayload,
)
from .schema import Edge, Label

type Data = dict[str, Any]


@dataclass
class Statement:
    query: str
    params: dict[str, Any]


@dataclass
class GraphWrite:
    """One commit's worth of nodes and edges. `message` is shown to people."""

    kind: str
    message: str
    recorded: list[tuple[Label, str]] = field(default_factory=list)
    nodes: dict[tuple[Label, str], tuple[str, Data]] = field(default_factory=dict)
    mentioned: dict[tuple[Label, str], str | None] = field(default_factory=dict)
    edges: dict[tuple[Label, Edge, Label], dict[tuple[str, str], Data]] = field(default_factory=dict)

    def node(self, label: Label, id: str, title: str, data: Data | None = None) -> None:
        self.nodes[(label, id)] = (title, data or {})

    def mention(self, label: Label, id: str, title: str | None = None) -> None:
        """Makes sure a node exists without overwriting what is already known about it."""
        self.mentioned.setdefault((label, id), title)

    def edge(self, start: tuple[Label, str], type: Edge, end: tuple[Label, str], data: Data | None = None) -> None:
        self.mention(*start)
        self.mention(*end)
        self.edges.setdefault((start[0], type, end[0]), {})[(start[1], end[1])] = data or {}

    def statements(self, workspace_id: str, source: str, at: str) -> list[Statement]:
        out: list[Statement] = []
        full: dict[Label, list[Data]] = {}
        for (label, id), (title, data) in self.nodes.items():
            full.setdefault(label, []).append({"id": id, "title": title, "data": data})
        bare: dict[Label, list[Data]] = {}
        for (label, id), known_title in self.mentioned.items():
            if (label, id) not in self.nodes:
                bare.setdefault(label, []).append({"id": id, "title": known_title})
        shared = {"workspaceId": workspace_id, "source": source, "at": at}
        for label, rows in full.items():
            out.append(
                Statement(
                    f"UNWIND $rows AS r MERGE (n:{label.value} {{id: r.id}}) "
                    "SET n.workspaceId = $workspaceId, n.source = $source, n.title = r.title, n.data = r.data, "
                    "n.createdAt = coalesce(n.createdAt, $at)",
                    {"rows": rows, **shared},
                )
            )
        for label, rows in bare.items():
            out.append(
                Statement(
                    f"UNWIND $rows AS r MERGE (n:{label.value} {{id: r.id}}) "
                    "SET n.workspaceId = $workspaceId, n.source = coalesce(n.source, $source), n.title = coalesce(n.title, r.title)",
                    {"rows": rows, "workspaceId": workspace_id, "source": source},
                )
            )
        for (start, type, end), pairs in self.edges.items():
            out.append(
                Statement(
                    f"UNWIND $rows AS r MERGE (a:{start.value} {{id: r.start}}) MERGE (b:{end.value} {{id: r.end}}) "
                    f"MERGE (a)-[e:{type.value}]->(b) "
                    "SET e.workspaceId = $workspaceId, e.source = $source, e.data = r.data",
                    {
                        "rows": [{"start": a, "end": b, "data": d} for (a, b), d in pairs.items()],
                        "workspaceId": workspace_id,
                        "source": source,
                    },
                )
            )
        return out


def text_id(prefix: str, text: str) -> str:
    """The same words give the same node, whatever their case and spacing."""
    words = re.sub(r"\s+", " ", unicodedata.normalize("NFKC", text)).strip().casefold()
    return f"{prefix}:{hashlib.sha256(words.encode()).hexdigest()[:20]}"


def shorten(text: str, limit: int = 80) -> str:
    line = re.sub(r"\s+", " ", text).strip()
    return line if len(line) <= limit else line[: limit - 1].rstrip() + "…"


def brand(p: BrandPayload) -> GraphWrite:
    w = GraphWrite("brand", f"Saved the brand profile for {shorten(p.name)}", [(Label.BRAND, p.brand_id)])
    w.node(Label.BRAND, p.brand_id, p.name, {"industry": p.industry, "sector": p.sector, "styles": p.styles, "moods": p.moods})
    return w


def lineage(p: LineagePayload) -> GraphWrite:
    ad, concept = (Label.AD, p.ad_id), (Label.CONCEPT, p.concept.id)
    campaign, group = (Label.CAMPAIGN, p.campaign_id), (Label.AUDIENCE_GROUP, p.group_id)
    w = GraphWrite("lineage", f'Recorded how "{shorten(p.concept.hook)}" was made, version {p.version}', [ad])
    version = {"version": p.version}

    w.mention(Label.BRAND, p.brand_id)
    w.node(*campaign, p.campaign.name, {"brandId": p.brand_id, "goal": p.campaign.goal})
    w.node(*group, p.group.name, {"campaignId": p.campaign_id, "description": p.group.description})
    w.node(
        *concept,
        p.concept.angle,
        {
            "hook": p.concept.hook,
            "offer": p.concept.offer,
            "visualIdea": p.concept.visual_idea,
            "explores": p.concept.explores,
            "campaignId": p.campaign_id,
            "groupId": p.group_id,
        },
    )
    w.node(
        *ad,
        p.concept.hook,
        {
            **p.traits.model_dump(by_alias=True),
            "hook": p.concept.hook,
            "framework": p.framework.key,
            "explores": p.concept.explores,
            "version": p.version,
            "brandId": p.brand_id,
            "campaignId": p.campaign_id,
            "groupId": p.group_id,
            "conceptId": p.concept.id,
            "goal": p.campaign.goal,
            "audience": p.group.name,
        },
    )
    w.edge(campaign, Edge.FOR, (Label.BRAND, p.brand_id))
    w.edge(campaign, Edge.HAS_GROUP, group)
    w.edge(ad, Edge.PART_OF, campaign)
    w.edge(ad, Edge.IN_GROUP, group)
    w.edge(ad, Edge.FROM_CONCEPT, concept, version)

    framework = (Label.FRAMEWORK, f"framework:{p.framework.key}")
    w.node(*framework, p.framework.name, {"key": p.framework.key, "version": p.framework.version})
    w.edge(concept, Edge.FOLLOWS, framework, {"version": p.framework.version})

    for label, prefix, value in (
        (Label.HOOK, "hook", p.traits.hook_type),
        (Label.FORMAT, "format", p.traits.format),
        (Label.STYLE, "style", p.traits.style),
    ):
        w.node(label, f"{prefix}:{value}", value.replace("_", " "), {"value": value})
        w.edge(ad, Edge.USES, (label, f"{prefix}:{value}"), version)

    for fact in p.facts:
        w.node(Label.FACT, fact.id, fact.text, {"sourceUrl": fact.source_url})
        w.edge(ad, Edge.USES_FACT, (Label.FACT, fact.id), version)
    for phrase in p.phrases:
        if phrase.kind == "objection":
            id = text_id("objection", phrase.text)
            w.node(Label.OBJECTION, id, phrase.text)
            w.edge(ad, Edge.ANSWERS, (Label.OBJECTION, id), version)
        else:
            id = text_id("phrase", phrase.text)
            w.node(Label.PHRASE, id, phrase.text, {"kind": phrase.kind})
            w.edge(ad, Edge.USES_PHRASE, (Label.PHRASE, id), version)
    for ref in p.references:
        w.node(Label.REFERENCE, ref.id, ref.title, {"takeaway": ref.takeaway})
        w.edge(concept, Edge.INSPIRED_BY, (Label.REFERENCE, ref.id), {"takeaway": ref.takeaway})
    for prompt in p.prompts:
        id = f"prompt:{prompt.template_key}@{prompt.version}"
        w.node(Label.PROMPT_TEMPLATE, id, prompt.template_key, {"templateKey": prompt.template_key, "version": prompt.version})
        w.edge(ad, Edge.USED_PROMPT, (Label.PROMPT_TEMPLATE, id), version)
    for asset in p.assets:
        w.node(
            Label.ASSET,
            asset.id,
            " ".join(filter(None, (asset.kind.replace("_", " "), asset.aspect))),
            {
                "kind": asset.kind,
                "aspect": asset.aspect,
                "modelId": asset.model_id,
                "seed": asset.seed,
                "costUsd": asset.cost_usd,
                "prompt": asset.prompt,
            },
        )
        w.edge(ad, Edge.MADE_FROM, (Label.ASSET, asset.id), version)
        w.node(Label.MODEL, f"model:{asset.model_id}", asset.model_id)
        w.edge((Label.ASSET, asset.id), Edge.PRODUCED_BY, (Label.MODEL, f"model:{asset.model_id}"))
    if p.based_on_ad_id and p.based_on_ad_id != p.ad_id:
        w.edge(ad, Edge.BASED_ON, (Label.AD, p.based_on_ad_id), version)
    return w


def platform_ad(p: PlatformAdPayload) -> GraphWrite:
    node = (Label.PLATFORM_AD, f"{p.platform}:{p.external_id}")
    w = GraphWrite("platform_ads", f"Published to {p.platform} as {shorten(p.external_id)}", [(Label.AD, p.ad_id)])
    w.node(
        *node,
        p.external_id,
        {
            "adId": p.ad_id,
            "campaignId": p.campaign_id,
            "platform": p.platform,
            "externalId": p.external_id,
            "objective": p.objective,
            "bidStrategy": p.bid_strategy,
            "dailyBudget": p.daily_budget,
        },
    )
    w.mention(Label.PLATFORM, f"platform:{p.platform}", p.platform)
    w.edge((Label.AD, p.ad_id), Edge.PUBLISHED_AS, node)
    w.edge(node, Edge.ON, (Label.PLATFORM, f"platform:{p.platform}"))
    return w


def brox_run(p: BroxRunPayload) -> GraphWrite:
    run = (Label.BROX_RUN, f"run:{p.study_id}:{p.round}")
    count = f"{len(p.items)} {'idea' if p.items and p.items[0].target_type == 'concept' else 'ad'}{'' if len(p.items) == 1 else 's'}"
    w = GraphWrite("brox_run", f"Added panel scores for {count}, round {p.round}")
    w.node(
        *run,
        f"Panel round {p.round}",
        {"studyId": p.study_id, "round": p.round, "adapter": p.adapter, "groupId": p.group_id, "campaignId": p.campaign_id},
    )
    w.edge(run, Edge.TESTED, (Label.CAMPAIGN, p.campaign_id))
    for item in p.items:
        target = (Label.CONCEPT if item.target_type == "concept" else Label.AD, item.target_id)
        score = (Label.JUDGE_SCORE, f"judge:{p.study_id}:{p.round}:{item.target_id}")
        w.recorded.append(target)
        w.node(
            *score,
            f"Round {p.round} score {item.score:g}",
            {
                "studyId": p.study_id,
                "round": p.round,
                "adapter": p.adapter,
                "groupId": p.group_id,
                "campaignId": p.campaign_id,
                **item.model_dump(by_alias=True),
            },
        )
        w.edge(run, Edge.GAVE, score)
        w.edge(target, Edge.JUDGED, score)
        w.edge(score, Edge.FOR, (Label.AUDIENCE_GROUP, p.group_id))
        for objection in filter(str.strip, item.objections):
            id = text_id("objection", objection)
            w.mention(Label.OBJECTION, id, objection)
            w.edge(score, Edge.RAISED, (Label.OBJECTION, id))
    return w


def outcome(p: OutcomePayload) -> GraphWrite:
    # Keyed by checkpoint, not by outcomeId, so scoring a day again replaces the earlier numbers.
    node = (Label.OUTCOME, f"outcome:{p.ad_id}:{p.platform}:{p.day}")
    w = GraphWrite("outcome", f"Scored day {p.day} on {p.platform}: {p.index:.2f} against the brand's average of 1", [(Label.AD, p.ad_id)])
    w.node(*node, f"Day {p.day} on {p.platform}", p.model_dump(by_alias=True))
    w.mention(Label.PLATFORM, f"platform:{p.platform}", p.platform)
    w.edge((Label.AD, p.ad_id), Edge.SCORED, node)
    w.edge(node, Edge.ON, (Label.PLATFORM, f"platform:{p.platform}"))
    return w


def insight(p: InsightPayload) -> GraphWrite:
    node = (Label.INSIGHT, p.insight_id)
    w = GraphWrite("insight", f"{'Learned' if p.enabled else 'Switched off'}: {shorten(p.text, 160)}", [node])
    w.node(*node, p.text, p.model_dump(by_alias=True, exclude={"insight_id"}))
    w.edge(node, Edge.ABOUT, (Label.BRAND, p.brand_id))
    for ad_id in p.ad_ids:
        w.edge(node, Edge.SUPPORTED_BY, (Label.AD, ad_id))
    return w


def edit(p: EditPayload, key: str) -> GraphWrite:
    node = (Label.EDIT, f"edit:{key}")
    what = p.field.replace("_", " ")
    w = GraphWrite("edit", f"Edited {what}" + (f": {shorten(p.instruction)}" if p.instruction else ""), [(Label.AD, p.ad_id)])
    w.node(*node, f"Edited {what}", p.model_dump(by_alias=True))
    w.edge((Label.AD, p.ad_id), Edge.HAS_EDIT, node)
    return w


def judge_grades(campaign_id: str, grades: list[JudgeGrade]) -> GraphWrite:
    w = GraphWrite("judge_grade", "Compared the panel's predictions with real results", [(Label.CAMPAIGN, campaign_id)])
    for g in grades:
        node = (Label.JUDGE_GRADE, f"grade:{campaign_id}:{g.scope.platform}:{g.scope.round}")
        w.node(
            *node, f"Panel trust on {g.scope.platform}, round {g.scope.round}", {"campaignId": campaign_id, **g.model_dump(by_alias=True)}
        )
        w.edge(node, Edge.GRADES, (Label.CAMPAIGN, campaign_id))
    return w


def build(payload: Payload, key: str) -> GraphWrite:
    match payload:
        case BrandPayload():
            return brand(payload)
        case LineagePayload():
            return lineage(payload)
        case PlatformAdPayload():
            return platform_ad(payload)
        case BroxRunPayload():
            return brox_run(payload)
        case OutcomePayload():
            return outcome(payload)
        case InsightPayload():
            return insight(payload)
        case EditPayload():
            return edit(payload, key)

"""Wire shapes, mirroring packages/core/src/domain/memory.ts. camelCase on the wire, snake_case here."""

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from pydantic.alias_generators import to_camel

Platform = Literal["meta", "tiktok", "snapchat", "reddit", "x"]
Goal = Literal["awareness", "traffic", "sales", "leads", "app_installs"]
AdFormat = Literal["image", "carousel", "video", "text"]
HookType = Literal["question", "offer", "story", "testimonial", "number", "how_to", "contrast", "statement"]
Style = Literal["product_photo", "lifestyle", "ugc", "graphic", "illustration", "screen"]
Source = Literal["real", "simulated"]
Branch = Literal["main", "demo"]
Id = Annotated[str, StringConstraints(min_length=1, max_length=300)]
WorkspaceId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")]


class Wire(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class BrandPayload(Wire):
    brand_id: Id
    name: str
    industry: str | None = None
    sector: str | None = None
    styles: list[str] = []
    moods: list[str] = []


class AdTraits(Wire):
    hook_type: HookType
    format: AdFormat
    style: Style
    angle: str
    framework: str
    has_person: bool
    has_price: bool
    has_proof: bool
    real_product_photo: bool
    concrete_offer: bool
    length_seconds: float | None = None
    word_count: int


class LineageCampaign(Wire):
    name: str
    goal: Goal


class LineageGroup(Wire):
    name: str
    description: str


class LineageConcept(Wire):
    id: Id
    angle: str
    hook: str
    offer: str
    visual_idea: str
    explores: bool


class LineageFramework(Wire):
    key: Id
    name: str
    version: int


class LineageFact(Wire):
    id: Id
    text: str
    source_url: str | None = None


class LineagePhrase(Wire):
    text: str
    kind: str


class LineageReference(Wire):
    id: Id
    title: str
    takeaway: str


class LineagePrompt(Wire):
    template_key: Id
    version: int


class LineageAsset(Wire):
    id: Id
    kind: str
    aspect: str | None = None
    model_id: str
    seed: int | None = None
    cost_usd: float
    prompt: str


class LineagePayload(Wire):
    ad_id: Id
    campaign_id: Id
    group_id: Id
    brand_id: Id
    version: int
    campaign: LineageCampaign
    group: LineageGroup
    concept: LineageConcept
    traits: AdTraits
    framework: LineageFramework
    facts: list[LineageFact]
    phrases: list[LineagePhrase]
    references: list[LineageReference]
    prompts: list[LineagePrompt]
    assets: list[LineageAsset]
    based_on_ad_id: str | None = None


class PlatformAdPayload(Wire):
    ad_id: Id
    campaign_id: Id
    platform: Platform
    external_id: Id
    objective: str | None = None
    bid_strategy: str | None = None
    daily_budget: float | None = None


class BroxRunItem(Wire):
    target_id: Id
    target_type: Literal["concept", "ad"]
    rank: int | None = None
    score: float
    confidence: float | None = None
    reasons: list[str] = []
    objections: list[str] = []
    feelings: list[str] = []


class BroxRunPayload(Wire):
    study_id: Id
    round: int
    adapter: str
    group_id: Id
    campaign_id: Id
    items: list[BroxRunItem]


class OutcomePayload(Wire):
    outcome_id: Id
    ad_id: Id
    platform: Platform
    day: Literal[1, 3, 7, 14]
    index: float
    cost_per_result: float | None = None
    ctr: float | None = None
    hook_rate: float | None = None
    frequency: float | None = None
    spend: float
    results: float
    is_final: bool
    enough_spend: bool


class InsightPayload(Wire):
    insight_id: Id
    brand_id: Id
    text: str
    trait: str | None = None
    value: str | None = None
    platform: str | None = None
    audience: str | None = None
    effect: float | None = None
    ad_ids: list[Id] = []
    enabled: bool = True


class EditPayload(Wire):
    ad_id: Id
    field: str
    instruction: str | None = None
    before: Any = None
    after: Any = None


type Payload = BrandPayload | LineagePayload | PlatformAdPayload | BroxRunPayload | OutcomePayload | InsightPayload | EditPayload


class WriteRequest[P: Payload](Wire):
    workspace_id: WorkspaceId
    source: Source
    idempotency_key: Id
    occurred_at: datetime
    payload: P


class WriteResponse(Wire):
    applied: bool
    commit: str | None


class TraitResult(Wire):
    trait: str
    value: str
    ads: int
    wins: int
    index: float
    platforms: list[str]


class UntriedTrait(Wire):
    trait: str
    value: str


class RecalledInsight(Wire):
    id: str
    text: str
    evidence: list[str]
    created_at: str


class TopAd(Wire):
    ad_id: str
    hook: str
    index: float


class RecallResponse(Wire):
    branch: Branch
    ads_seen: int
    winning: list[TraitResult]
    losing: list[TraitResult]
    untried: list[UntriedTrait]
    insights: list[RecalledInsight]
    objections: list[str]
    phrases: list[str]
    top_ads: list[TopAd]


class LineageNode(Wire):
    id: str
    label: str
    title: str
    detail: dict[str, Any]


class LineageEdge(Wire):
    from_: str = Field(alias="from")
    to: str
    type: str


class LineageCommit(Wire):
    id: str
    at: str
    message: str


class LineageResponse(Wire):
    ad_id: str
    branch: Branch
    nodes: list[LineageNode]
    edges: list[LineageEdge]
    commits: list[LineageCommit]


class GradeRequest(Wire):
    workspace_id: WorkspaceId
    sector: str
    campaign_id: Id


class JudgeScope(Wire):
    sector: str
    platform: str
    round: int


class JudgeGrade(Wire):
    scope: JudgeScope
    comparisons: int
    match_rate: float | None
    weight: float


class ModeRequest(Wire):
    workspace_id: WorkspaceId
    branch: Branch


class ModeResponse(Wire):
    workspace_id: str
    branch: Branch


class WorkspaceRequest(Wire):
    workspace_id: WorkspaceId


class ResetResponse(Wire):
    workspace_id: str
    removed_nodes: int
    commit: str | None


class GraphCounts(Wire):
    workspace_id: str
    branch: Branch
    schema_version: str | None
    nodes: dict[str, int]
    edges: dict[str, int]
    total_nodes: int
    total_edges: int
    writes: int


class EmbedRequest(Wire):
    texts: list[str]


class EmbedResponse(Wire):
    vectors: list[list[float]]


class HealthResponse(Wire):
    ok: bool
    turingdb: bool
    detail: str

import uuid
from typing import Any

from fastapi.testclient import TestClient

SERVICE_TOKEN = "service-token"
TURING_TOKEN = "turing-token"
AWKWARD = (
    "it's a \"test\" \\ back\\'slash\nnew line\ttab 😀👩‍👩‍👧 İstanbul'da çığ şöğü العربية مرحبا ${x} {{y}} `z` }) DETACH DELETE n // \r end"
)

type Json = dict[str, Any]


class Api:
    """A signed-in client working in a fresh workspace."""

    def __init__(self, client: TestClient) -> None:
        self.http = client
        self.http.headers["Authorization"] = f"Bearer {SERVICE_TOKEN}"
        self.workspace = str(uuid.uuid4())
        self._keys = 0

    def send(
        self, path: str, payload: Json, *, key: str | None = None, source: str = "simulated", at: str = "2026-12-12T10:00:00Z"
    ) -> Json:
        self._keys += 1
        body = {
            "workspaceId": self.workspace,
            "source": source,
            "idempotencyKey": key or f"{self.workspace}:{path}:{self._keys}",
            "occurredAt": at,
            "payload": payload,
        }
        answer: Json = self.post(path, body)
        return answer

    def post(self, path: str, body: Json, status: int = 200) -> Any:
        response = self.http.post(path, json=body)
        assert response.status_code == status, response.text
        return response.json()

    def get(self, path: str, status: int = 200, **params: str) -> Any:
        response = self.http.get(path, params={"workspace_id": self.workspace, **params})
        assert response.status_code == status, response.text
        return response.json()

    def mode(self, branch: str) -> None:
        self.post("/mode", {"workspaceId": self.workspace, "branch": branch})


def traits(**changes: Any) -> Json:
    return {
        "hookType": "question", "format": "image", "style": "lifestyle", "angle": "save time", "framework": "pas", "hasPerson": True, "hasPrice": False,
        "hasProof": True, "realProductPhoto": True, "concreteOffer": True, "lengthSeconds": None, "wordCount": 18, **changes,
    }  # fmt: skip


def lineage(ad: str, *, campaign: str = "camp-1", group: str = "group-1", brand: str = "brand-1", version: int = 1, **changes: Any) -> Json:
    base: Json = {
        "adId": ad, "campaignId": campaign, "groupId": group, "brandId": brand, "version": version,
        "campaign": {"name": "Spring launch", "goal": "sales"}, "group": {"name": "Busy parents", "description": "Parents who plan the week on Sunday"},
        "concept": {"id": f"concept-{ad}", "angle": "save time", "hook": f"Hook of {ad}?", "offer": "First week free", "visualIdea": "A calm kitchen", "explores": False},
        "traits": traits(), "framework": {"key": "pas", "name": "Problem, agitate, solve", "version": 2},
        "facts": [{"id": "fact-1", "text": "Delivered in 24 hours", "sourceUrl": "https://example.com/delivery"}, {"id": "fact-2", "text": "Rated 4.8"}],
        "phrases": [{"text": "no time to cook", "kind": "pain"}, {"text": "Too expensive", "kind": "objection"}],
        "references": [{"id": "ref-1", "title": "Quiet morning poster", "takeaway": "One focal point"}],
        "prompts": [{"templateKey": "copy.write", "version": 3}, {"templateKey": "image.make", "version": 1}],
        "assets": [
            {"id": f"asset-{ad}-{version}-1", "kind": "image", "aspect": "9:16", "modelId": "vendor/model-a", "seed": 9007199254740991, "costUsd": 0.04, "prompt": "A calm kitchen at dawn"},
            {"id": f"asset-{ad}-{version}-2", "kind": "image", "aspect": "1:1", "modelId": "vendor/model-a", "seed": None, "costUsd": 0.04, "prompt": "Same, square"},
        ],
        "basedOnAdId": None,
    }  # fmt: skip
    return {**base, **changes}


def outcome(
    ad: str, index: float, *, platform: str = "meta", day: int = 7, spend: float = 100, enough: bool = True, final: bool = True
) -> Json:
    return {
        "outcomeId": f"{ad}-{platform}-{day}", "adId": ad, "platform": platform, "day": day, "index": index, "costPerResult": 5.0, "ctr": 0.012,
        "hookRate": None, "frequency": 1.4, "spend": spend, "results": 20, "isFinal": final, "enoughSpend": enough,
    }  # fmt: skip


def judged(target: str, rank: int, score: float, target_type: str = "ad", objections: list[str] | None = None) -> Json:
    return {
        "targetId": target, "targetType": target_type, "rank": rank, "score": score, "confidence": 0.6, "reasons": ["Clear offer"],
        "objections": objections or [], "feelings": ["curious"],
    }  # fmt: skip


def brox_run(*items: Json, round: int = 2, study: str = "study-1", campaign: str = "camp-1", group: str = "group-1") -> Json:
    return {"studyId": study, "round": round, "adapter": "simulated", "groupId": group, "campaignId": campaign, "items": list(items)}

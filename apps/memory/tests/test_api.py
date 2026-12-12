import signal
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest
from fastapi.testclient import TestClient

from memory_service.app import create_app

from .conftest import TuringServer, make_settings
from .helpers import AWKWARD, Api, brox_run, judged, lineage, outcome, traits

BRAND = {"brandId": "brand-1", "name": "Good Food", "industry": "Food", "sector": "food", "styles": ["calm"], "moods": ["warm"]}


def full_story(api: Api, ad: str = "ad-1") -> None:
    api.send("/brand", BRAND)
    api.send("/brox-run", brox_run(judged(f"concept-{ad}", 1, 3.9, "concept", ["Looks pricey"]), round=1, study="study-0"))
    api.send("/lineage", lineage(ad), at="2026-12-12T11:00:00Z")
    api.send("/brox-run", brox_run(judged(ad, 1, 4.2, objections=["Looks pricey", "Is it fresh?"])))
    api.send(
        "/platform-ads",
        {
            "adId": ad,
            "campaignId": "camp-1",
            "platform": "meta",
            "externalId": "123_456",
            "objective": "SALES",
            "bidStrategy": None,
            "dailyBudget": 20,
        },
    )
    api.send("/outcome", outcome(ad, 1.3))
    api.send("/edit", {"adId": ad, "field": "headline", "instruction": "Shorter", "before": {"headline": "Long"}, "after": "Short"})


def test_everything_but_health_needs_the_token(api: Api) -> None:
    open_client = TestClient(api.http.app)
    assert open_client.get("/health").json() == {"ok": True, "turingdb": True, "detail": "Ready"}
    for method, path in [
        ("POST", p)
        for p in (
            "/brand",
            "/lineage",
            "/platform-ads",
            "/brox-run",
            "/outcome",
            "/insight",
            "/edit",
            "/grade-judge",
            "/mode",
            "/reset-demo",
            "/embed",
            "/rebuild-check",
        )
    ] + [("GET", "/recall"), ("GET", "/lineage/x")]:
        for headers in ({}, {"Authorization": "Bearer wrong"}):
            assert open_client.request(method, path, json={}, headers=headers).status_code == 401, path
    assert open_client.get("/openapi.json").status_code == 404


def test_lineage_is_the_full_recipe(api: Api) -> None:
    full_story(api)
    api.send(
        "/insight",
        {
            "insightId": "insight-1",
            "brandId": "brand-1",
            "text": "Questions win",
            "trait": "hookType",
            "value": "question",
            "platform": "meta",
            "audience": None,
            "effect": 0.3,
            "adIds": ["ad-1"],
            "enabled": True,
        },
    )
    recipe = api.get("/lineage/ad-1")
    labels = {n["label"] for n in recipe["nodes"]}
    assert labels >= {
        "Ad",
        "Concept",
        "Campaign",
        "AudienceGroup",
        "Brand",
        "Framework",
        "Fact",
        "Phrase",
        "Objection",
        "Reference",
        "PromptTemplate",
        "Asset",
        "Model",
        "Hook",
        "Format",
        "Style",
        "JudgeScore",
        "BroxRun",
        "PlatformAd",
        "Platform",
        "Outcome",
        "Edit",
        "Insight",
    }
    ids = [n["id"] for n in recipe["nodes"]]
    assert len(ids) == len(set(ids)) and "ad-1" in ids
    assert all(e["from"] in ids and e["to"] in ids for e in recipe["edges"])
    assert [n["title"] for n in recipe["nodes"] if n["label"] == "Brand"] == ["Good Food"]
    assert len([n for n in recipe["nodes"] if n["label"] == "JudgeScore"]) == 2
    assert next(n for n in recipe["nodes"] if n["id"] == "asset-ad-1-1-1")["detail"]["seed"] == 9007199254740991
    assert all(n["detail"]["source"] == "simulated" for n in recipe["nodes"])
    messages = [c["message"] for c in recipe["commits"]]
    assert (
        messages[0] == "Added panel scores for 1 idea, round 1"
        and messages[1] == 'Recorded how "Hook of ad-1?" was made, version 1'
        and len(messages) == 6
    )
    assert len({c["id"] for c in recipe["commits"]}) == 6 and all(c["id"] for c in recipe["commits"])
    assert recipe["commits"][1]["at"] == "2026-12-12T11:00:00.000Z"
    api.get("/lineage/unknown", status=404)


def test_a_new_version_replaces_the_old_recipe(api: Api) -> None:
    api.send("/lineage", lineage("ad-1"))
    api.send(
        "/lineage",
        lineage("ad-1", version=2, traits=traits(hookType="story"), facts=[{"id": "fact-9", "text": "New fact"}], basedOnAdId="ad-0"),
    )
    recipe = api.get("/lineage/ad-1")
    by_label = {label: [n["id"] for n in recipe["nodes"] if n["label"] == label] for label in ("Asset", "Fact", "Hook", "Ad")}
    assert by_label == {"Asset": ["asset-ad-1-2-1", "asset-ad-1-2-2"], "Fact": ["fact-9"], "Hook": ["hook:story"], "Ad": ["ad-1", "ad-0"]}


def test_the_same_key_is_applied_once_even_after_a_crash(api: Api, turing: TuringServer) -> None:
    first = api.send("/lineage", lineage("ad-1"), key="key-1")
    assert first["applied"] is True and first["commit"]
    api.send("/outcome", outcome("ad-1", 1.1), key="key-2")
    before = api.post("/rebuild-check", {"workspaceId": api.workspace})
    assert before["schemaVersion"] == "0001_paid_ads_model" and before["writes"] == 2

    turing.restart(signal.SIGKILL)
    assert api.send("/lineage", lineage("ad-1"), key="key-1") == {"applied": False, "commit": first["commit"]}
    with TestClient(create_app(make_settings(turing.port))) as fresh:
        fresh_api = Api(fresh)
        fresh_api.workspace = api.workspace
        assert fresh_api.send("/lineage", lineage("ad-1"), key="key-1") == {"applied": False, "commit": first["commit"]}
    assert api.post("/rebuild-check", {"workspaceId": api.workspace}) == before


def test_parallel_writes_do_not_duplicate_shared_nodes(api: Api) -> None:
    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(lambda i: api.send("/lineage", lineage(f"ad-{i % 6}"), key=f"key-{i % 6}"), range(12)))
    assert sum(r["applied"] for r in results) == 6
    nodes = api.post("/rebuild-check", {"workspaceId": api.workspace})["nodes"]
    assert (nodes["Ad"], nodes["Campaign"], nodes["Fact"], nodes["Brand"], nodes["MemoryWrite"]) == (6, 1, 2, 1, 6)


def test_awkward_text_comes_back_unchanged(api: Api) -> None:
    payload = lineage(
        "ad-1", facts=[{"id": "fact-1", "text": AWKWARD, "sourceUrl": AWKWARD}], phrases=[{"text": AWKWARD, "kind": "phrase"}]
    )
    payload["concept"]["hook"] = payload["campaign"]["name"] = payload["assets"][0]["prompt"] = AWKWARD
    api.send("/lineage", payload, key=AWKWARD)
    api.send(
        "/edit", {"adId": "ad-1", "field": "headline", "instruction": AWKWARD, "before": AWKWARD, "after": {AWKWARD: [AWKWARD, None, 1.5]}}
    )
    nodes = {n["label"]: n for n in api.get("/lineage/ad-1")["nodes"] if n["label"] != "Asset" or n["detail"]["prompt"] == AWKWARD}
    assert nodes["Ad"]["detail"]["hook"] == nodes["Campaign"]["title"] == nodes["Fact"]["title"] == nodes["Phrase"]["title"] == AWKWARD
    assert nodes["Fact"]["detail"]["sourceUrl"] == nodes["Asset"]["detail"]["prompt"] == AWKWARD
    assert nodes["Edit"]["detail"]["after"] == {AWKWARD: [AWKWARD, None, 1.5]}
    assert api.send("/lineage", payload, key=AWKWARD)["applied"] is False


def test_demo_and_real_lessons_never_mix(api: Api) -> None:
    api.send("/lineage", lineage("ad-demo"), key="shared")
    for ad in ("a", "b"):
        api.send("/lineage", lineage(ad))
        api.send("/outcome", outcome(ad, 1.6))
    assert api.get("/recall", brand_id="brand-1")["adsSeen"] == 2

    api.mode("main")
    recalled = api.get("/recall", brand_id="brand-1")
    assert (recalled["branch"], recalled["adsSeen"], recalled["winning"]) == ("main", 0, [])
    api.send("/outcome", outcome("a", 0.4, day=14))  # a late simulated row still goes to the demo graph
    api.send("/lineage", lineage("ad-real", brand="brand-real"), source="real")
    assert api.send("/lineage", lineage("ad-demo"), key="shared", source="real")["applied"] is False
    assert api.post("/rebuild-check", {"workspaceId": api.workspace})["nodes"]["Ad"] == 1
    assert api.get("/lineage/ad-real")["branch"] == "main" and api.get("/lineage/ad-demo")["branch"] == "demo"
    assert "real results" in api.post("/reset-demo", {"workspaceId": api.workspace}, status=409)["detail"]

    api.mode("demo")
    assert api.get("/recall", brand_id="brand-1")["topAds"][0]["adId"] == "b"


def test_mode_survives_a_service_restart(api: Api, turing: TuringServer) -> None:
    api.mode("main")
    with TestClient(create_app(make_settings(turing.port))) as fresh:
        fresh_api = Api(fresh)
        fresh_api.workspace = api.workspace
        assert fresh_api.get("/recall", brand_id="b")["branch"] == "main"


def test_reset_empties_the_demo_and_allows_a_rebuild(api: Api) -> None:
    full_story(api)
    assert api.post("/reset-demo", {"workspaceId": api.workspace})["removedNodes"] > 20
    after = api.post("/rebuild-check", {"workspaceId": api.workspace})
    assert after["nodes"] == {"SchemaMigration": 1} and after["totalEdges"] == 0
    api.get("/lineage/ad-1", status=404)
    assert api.send("/lineage", lineage("ad-1"), key="again")["applied"] is True
    assert api.get("/lineage/ad-1")["commits"][0]["id"]
    api.workspace = "never-used"
    assert api.post("/reset-demo", {"workspaceId": "never-used"}) == {"workspaceId": "never-used", "removedNodes": 0, "commit": None}


def test_recall_for_a_new_brand_is_empty_but_useful(api: Api) -> None:
    recalled = api.get("/recall", brand_id="nobody", platforms="meta,x", goal="sales", audience="Busy parents")
    assert recalled["branch"] == "demo" and recalled["adsSeen"] == 0 and recalled["insights"] == []
    assert {"trait": "hookType", "value": "question"} in recalled["untried"]
    api.get("/recall", brand_id="b", platforms="myspace", status=422)


def test_recall_brings_back_insights_objections_and_phrases(api: Api) -> None:
    full_story(api)
    rule = {
        "insightId": "i1",
        "brandId": "brand-1",
        "text": "Questions win",
        "trait": "hookType",
        "value": "question",
        "platform": None,
        "audience": None,
        "effect": 0.3,
        "adIds": ["ad-1"],
        "enabled": True,
    }
    api.send("/insight", rule)
    recalled = api.get("/recall", brand_id="brand-1", platforms="meta")
    assert recalled["insights"] == [{"id": "i1", "text": "Questions win", "evidence": ["ad-1"], "createdAt": "2026-12-12T10:00:00.000Z"}]
    assert recalled["objections"] == ["Looks pricey", "Is it fresh?"]
    assert recalled["phrases"] == ["no time to cook"]
    assert recalled["topAds"][0]["hook"] == "Hook of ad-1?"
    api.send("/insight", {**rule, "enabled": False})
    assert api.get("/recall", brand_id="brand-1")["insights"] == []
    assert api.get("/recall", brand_id="someone-else")["objections"] == []


def test_judge_is_graded_against_real_order(api: Api) -> None:
    for i in range(4):
        api.send("/lineage", lineage(f"ad-{i}"))
        api.send("/outcome", outcome(f"ad-{i}", 1.5 - i * 0.2))
    api.send("/brox-run", brox_run(*(judged(f"ad-{i}", i + 1, 4 - i * 0.5) for i in range(4))))
    body = {"workspaceId": api.workspace, "sector": "food", "campaignId": "camp-1"}
    grades = api.post("/grade-judge", body)
    assert grades == [{"scope": {"sector": "food", "platform": "meta", "round": 2}, "comparisons": 6, "matchRate": 1.0, "weight": 0.6875}]
    writes = api.post("/rebuild-check", {"workspaceId": api.workspace})["writes"]
    assert api.post("/grade-judge", body) == grades
    assert api.post("/rebuild-check", {"workspaceId": api.workspace})["writes"] == writes
    assert api.post("/grade-judge", {**body, "campaignId": "unknown"}) == []


def test_bad_bodies_are_refused(api: Api) -> None:
    assert api.http.post("/outcome", json={"workspaceId": api.workspace}).status_code == 422
    body = {"workspaceId": "a b; DROP", "source": "real", "idempotencyKey": "k", "occurredAt": "2026-12-12T10:00:00Z", "payload": BRAND}
    assert api.http.post("/brand", json=body).status_code == 422
    assert api.http.post("/embed", json={"texts": ["x"] * 257}).status_code == 422


def test_turingdb_down_is_a_clear_retryable_error(api: Api, turing: TuringServer) -> None:
    api.send("/lineage", lineage("ad-1"))
    turing.stop()
    try:
        assert api.http.get("/health").json()["ok"] is False
        response = api.http.get("/lineage/ad-1", params={"workspace_id": api.workspace})
        assert response.status_code == 503 and "not answering" in response.json()["detail"]
    finally:
        turing.start()
    assert api.get("/lineage/ad-1")["adId"] == "ad-1"


def test_fast_enough_with_300_ads(api: Api) -> None:
    for i in range(300):
        ad = f"ad-{i}"
        api.send(
            "/lineage",
            lineage(ad, campaign=f"c{i // 12}", group=f"g{i // 4}", traits=traits(hookType=("question", "offer", "story")[i % 3])),
        )
        api.send("/outcome", outcome(ad, (1.4, 1.0, 0.6)[i % 3], platform=("meta", "tiktok")[i % 2]))

    def slowest(path: str, **params: Any) -> float:
        times = []
        for _ in range(10):
            start = time.perf_counter()
            api.get(path, **params)
            times.append((time.perf_counter() - start) * 1000)
        return max(times)

    recalled = api.get("/recall", brand_id="brand-1", platforms="meta", goal="sales")
    assert recalled["adsSeen"] == 300 and recalled["winning"][0]["value"] == "question" and recalled["losing"][0]["value"] == "story"
    lineage_ms, recall_ms = slowest("/lineage/ad-150"), slowest("/recall", brand_id="brand-1", platforms="meta", goal="sales")
    print(f"300 ads: slowest lineage {lineage_ms:.0f} ms, slowest recall {recall_ms:.0f} ms")
    assert lineage_ms < 300 and recall_ms < 500


@pytest.mark.parametrize("texts", [["Fresh meals at your door", "Kapınıza taze yemek", "وجبات طازجة", "Tax advice for lawyers", ""]])
def test_embeddings_are_unit_length_and_multilingual(api: Api, texts: list[str]) -> None:
    vectors = api.post("/embed", {"texts": texts})["vectors"]
    assert [len(v) for v in vectors] == [384] * len(texts)
    assert all(abs(sum(x * x for x in v) - 1) < 1e-4 for v in vectors)
    near, far = (sum(a * b for a, b in zip(vectors[0], vectors[i], strict=True)) for i in (1, 3))
    assert near > 0.6 > far
    assert api.post("/embed", {"texts": []}) == {"vectors": []}

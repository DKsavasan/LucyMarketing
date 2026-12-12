import asyncio
import logging
import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, get_args

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from turingdb import TuringDBException

from . import models as m
from .embed import Embedder
from .recall import RecallQuery
from .settings import Settings
from .store import RefusedOnMain, Store
from .turing import Turing, TuringUnavailable

log = logging.getLogger("memory.app")


def create_app(settings: Settings) -> FastAPI:
    turing = Turing(settings)
    store = Store(turing, settings)
    embedder = Embedder(settings)
    token = settings.memory_service_token.get_secret_value().encode()
    bearer = HTTPBearer(auto_error=False)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        warming = asyncio.create_task(asyncio.to_thread(embedder.warm)) if settings.memory_embed_warm else None
        yield
        if warming:
            warming.cancel()

    def signed_in(given: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> None:
        if given is None or not secrets.compare_digest(given.credentials.encode(), token):
            raise HTTPException(401, "Missing or wrong token", headers={"WWW-Authenticate": "Bearer"})

    app = FastAPI(title="MarketOne memory", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    api = APIRouter(dependencies=[Depends(signed_in)])

    @app.exception_handler(TuringUnavailable)
    async def unavailable(_: Request, error: TuringUnavailable) -> JSONResponse:
        log.error("TuringDB unavailable: %s", error)
        return JSONResponse({"detail": "The memory database is not answering. Try again in a moment."}, 503, {"Retry-After": "5"})

    @app.exception_handler(TuringDBException)
    async def failed(request: Request, error: TuringDBException) -> JSONResponse:
        log.error("query failed on %s: %s", request.url.path, error)
        return JSONResponse({"detail": "The memory database refused the request."}, 500)

    @app.get("/health")
    async def health() -> m.HealthResponse:
        problem = await asyncio.to_thread(turing.ping)
        if problem:
            log.warning("health check: %s", problem)
        return m.HealthResponse(ok=problem is None, turingdb=problem is None, detail="TuringDB is not answering" if problem else "Ready")

    @api.post("/brand")
    async def brand(body: m.WriteRequest[m.BrandPayload]) -> m.WriteResponse:
        return await store.write(body)

    @api.post("/lineage")
    async def lineage(body: m.WriteRequest[m.LineagePayload]) -> m.WriteResponse:
        return await store.write(body)

    @api.post("/platform-ads")
    async def platform_ads(body: m.WriteRequest[m.PlatformAdPayload]) -> m.WriteResponse:
        return await store.write(body)

    @api.post("/brox-run")
    async def brox_run(body: m.WriteRequest[m.BroxRunPayload]) -> m.WriteResponse:
        return await store.write(body)

    @api.post("/outcome")
    async def outcome(body: m.WriteRequest[m.OutcomePayload]) -> m.WriteResponse:
        return await store.write(body)

    @api.post("/insight")
    async def insight(body: m.WriteRequest[m.InsightPayload]) -> m.WriteResponse:
        return await store.write(body)

    @api.post("/edit")
    async def edit(body: m.WriteRequest[m.EditPayload]) -> m.WriteResponse:
        return await store.write(body)

    @api.get("/recall")
    async def recall(
        workspace_id: m.WorkspaceId,
        brand_id: m.Id,
        audience: str | None = None,
        platforms: Annotated[str, Query(description="Comma separated")] = "",
        goal: m.Goal | None = None,
    ) -> m.RecallResponse:
        wanted = [p.strip() for p in platforms.split(",") if p.strip()]
        if unknown := [p for p in wanted if p not in get_args(m.Platform)]:
            raise HTTPException(422, f"Unknown platform: {', '.join(unknown)}")
        return await store.recall(workspace_id, brand_id, RecallQuery(audience or None, wanted, goal))

    @api.get("/lineage/{ad_id}")
    async def read_lineage(ad_id: str, workspace_id: m.WorkspaceId) -> m.LineageResponse:
        found = await store.lineage(workspace_id, ad_id)
        if found is None:
            raise HTTPException(404, "No record of how this ad was made")
        return found

    @api.post("/grade-judge")
    async def grade_judge(body: m.GradeRequest) -> list[m.JudgeGrade]:
        return await store.grade_judge(body.workspace_id, body.sector, body.campaign_id)

    @api.post("/mode")
    async def mode(body: m.ModeRequest) -> m.ModeResponse:
        await store.set_branch(body.workspace_id, body.branch)
        return m.ModeResponse(workspace_id=body.workspace_id, branch=body.branch)

    @api.post("/reset-demo")
    async def reset_demo(body: m.WorkspaceRequest) -> m.ResetResponse:
        try:
            return await store.reset_demo(body.workspace_id)
        except RefusedOnMain as error:
            raise HTTPException(409, "This workspace uses real results, so its memory cannot be cleared") from error

    @api.post("/rebuild-check")
    async def rebuild_check(body: m.WorkspaceRequest) -> m.GraphCounts:
        return await store.counts(body.workspace_id)

    @api.post("/embed")
    async def embed(body: m.EmbedRequest) -> m.EmbedResponse:
        if len(body.texts) > settings.memory_embed_max_batch:
            raise HTTPException(422, f"Send at most {settings.memory_embed_max_batch} texts at a time")
        return m.EmbedResponse(vectors=await asyncio.to_thread(embedder.embed, body.texts))

    app.include_router(api)
    return app


def from_env() -> FastAPI:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    return create_app(Settings())

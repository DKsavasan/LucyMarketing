"""Every operation the service offers, on top of TuringDB.

Each workspace has two graphs: `ws_<id>` is the main branch and `ws_<id>_demo` is the demo branch. A TuringDB change that is
never submitted lives only in the server's memory and is gone after a restart, so it cannot hold the demo branch.
Which branch is active is kept in the graph `marketone_meta`, so this service has no state of its own.
"""

import asyncio
import hashlib
import json
import logging
import re
from collections import defaultdict
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from turingdb import TuringDBException

from . import judge, writes
from .lineage import commit_hashes, read_lineage
from .models import (
    Branch,
    GraphCounts,
    JudgeGrade,
    LineageResponse,
    Payload,
    RecallResponse,
    ResetResponse,
    Source,
    WriteRequest,
    WriteResponse,
)
from .recall import RecallQuery, RecallRows, recall
from .schema import EDGE_PROPERTIES, MIGRATIONS, NODE_PROPERTIES, Edge, Label
from .settings import Settings
from .turing import GraphMissing, Session, Turing
from .writes import GraphWrite

log = logging.getLogger("memory.store")

META_GRAPH = "marketone_meta"
DEFAULT_BRANCH: Branch = "demo"
_UUID = re.compile(r"^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$")


class RefusedOnMain(Exception):
    pass


def graph_name(workspace_id: str, branch: Branch) -> str:
    """TuringDB only allows letters, digits and underscores. Ids that are not UUIDs get a hash, so two ids never share a graph."""
    if _UUID.match(workspace_id):
        base = f"ws_{workspace_id.replace('-', '').lower()}"
    else:
        base = f"ws_{re.sub(r'[^A-Za-z0-9]', '_', workspace_id)}_{hashlib.sha256(workspace_id.encode()).hexdigest()[:10]}"
    return base if branch == "main" else f"{base}_demo"


def _iso(at: datetime) -> str:
    aware = at if at.tzinfo else at.replace(tzinfo=UTC)
    return aware.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _earlier_write(s: Session, key: str) -> WriteResponse | None:
    rows = s.rows(f"MATCH (w:{Label.MEMORY_WRITE.value} {{id: $key}}) RETURN w.data AS data", {"key": key})
    if not rows:
        return None
    parent = rows[0]["data"]["parent"]
    return WriteResponse(applied=False, commit=commit_hashes(s.history(), [parent]).get(parent))


class Store:
    def __init__(self, turing: Turing, settings: Settings) -> None:
        self._turing = turing
        self._settings = settings
        self._rules = settings.memory_rules
        self._locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
        self._branches: dict[str, Branch] = {}
        self._ready: set[str] = set()
        self._since_merge: defaultdict[str, int] = defaultdict(int)

    # Branches

    def _read_branch(self, workspace_id: str) -> Branch:
        query = f"MATCH (w:{Label.WORKSPACE.value} {{id: $id}}) RETURN w.data AS data"
        try:
            rows = self._turing.run(META_GRAPH, lambda s: s.rows(query, {"id": workspace_id}))
        except GraphMissing:
            return DEFAULT_BRANCH
        return "main" if rows and rows[0]["data"].get("branch") == "main" else "demo"

    async def branch(self, workspace_id: str) -> Branch:
        if workspace_id not in self._branches:
            self._branches[workspace_id] = await asyncio.to_thread(self._read_branch, workspace_id)
        return self._branches[workspace_id]

    async def set_branch(self, workspace_id: str, branch: Branch) -> None:
        def work(s: Session) -> None:
            with s.change():
                s.rows(
                    f"MERGE (w:{Label.WORKSPACE.value} {{id: $id}}) "
                    "SET w.workspaceId = $id, w.data = $data, w.createdAt = coalesce(w.createdAt, $at)",
                    {"id": workspace_id, "data": {"branch": branch}, "at": _iso(datetime.now(UTC))},
                )

        async with self._locks[workspace_id], self._locks[META_GRAPH]:
            if await self.branch(workspace_id) != branch:
                await asyncio.to_thread(self._turing.run, META_GRAPH, work, create=True)
                self._branches[workspace_id] = branch

    async def _target(self, workspace_id: str, source: Source) -> Branch:
        """Simulated rows never reach main, even when they arrive after the switch to real accounts."""
        if source == "simulated" and not self._settings.memory_allow_simulated_on_main:
            return "demo"
        return await self.branch(workspace_id)

    # Writes

    def _prepare(self, s: Session) -> None:
        """Once per graph and process: clear what a crash left open and bring the schema up to date. Needs the write lock."""
        if s.graph in self._ready:
            return
        if dropped := s.drop_open_changes():
            log.warning("dropped %d unfinished changes on %s", dropped, s.graph)
        label = Label.SCHEMA_MIGRATION.value
        applied = {r["id"] for r in s.rows(f"MATCH (m:{label}) RETURN m.id AS id")}
        for migration in MIGRATIONS:
            if migration.id in applied:
                continue
            with s.change():
                for statement in migration.statements:
                    s.rows(statement)
                s.rows(
                    f"CREATE (m:{label} {{id: $id, title: $title, createdAt: $at, data: $data}})",
                    {
                        "id": migration.id,
                        "title": migration.summary,
                        "at": _iso(datetime.now(UTC)),
                        "data": {
                            "nodes": [x.value for x in Label],
                            "edges": [x.value for x in Edge],
                            "nodeProperties": list(NODE_PROPERTIES),
                            "edgeProperties": list(EDGE_PROPERTIES),
                        },
                    },
                )
        self._ready.add(s.graph)

    def _commit(self, s: Session, workspace_id: str, source: Source, key: str, at: str, write: GraphWrite) -> str:
        label = Label.MEMORY_WRITE.value
        parent = s.head()
        sequence = s.rows(f"MATCH (w:{label}) RETURN count(w) AS n")[0]["n"]
        record = (Label.MEMORY_WRITE, key)
        write.node(
            *record, write.message, {"kind": write.kind, "parent": parent, "sequence": sequence, "writtenAt": _iso(datetime.now(UTC))}
        )
        for target in write.recorded:
            write.edge(record, Edge.RECORDED, target)
        with s.change():
            for statement in write.statements(workspace_id, source, at):
                s.rows(statement.query, statement.params)
        commit = s.head()
        self._since_merge[s.graph] += 1
        if self._since_merge[s.graph] >= self._settings.memory_merge_every:
            self._merge(s)
        return commit

    def _merge(self, s: Session) -> None:
        self._since_merge[s.graph] = 0
        try:
            s.merge_dataparts()
        except TuringDBException as error:
            log.warning("could not merge data parts of %s: %s", s.graph, error)

    async def _locked[T](self, workspace_id: str, work: Callable[[], T]) -> T:
        """One writer per workspace: TuringDB does not notice when two changes create the same node."""
        async with self._locks[workspace_id]:
            running = asyncio.ensure_future(asyncio.to_thread(work))
            try:
                return await asyncio.shield(running)
            except asyncio.CancelledError:
                await asyncio.wait([running])  # the thread cannot be stopped, so keep the lock until it is done
                raise

    def _change[T](self, graph: str, work: Callable[[Session], T]) -> T:
        def prepared(s: Session) -> T:
            self._prepare(s)
            return work(s)

        return self._turing.run(graph, prepared, create=True)

    def _used_elsewhere(self, graph: str, key: str) -> WriteResponse | None:
        try:
            return self._turing.run(graph, lambda s: _earlier_write(s, key))
        except GraphMissing:
            return None

    async def write[P: Payload](self, request: WriteRequest[P]) -> WriteResponse:
        key, workspace_id = request.idempotency_key, request.workspace_id
        branch = await self._target(workspace_id, request.source)
        other_branch: Branch = "main" if branch == "demo" else "demo"

        def record(s: Session) -> WriteResponse:
            if earlier := _earlier_write(s, key):
                return earlier
            write = writes.build(request.payload, key)
            return WriteResponse(applied=True, commit=self._commit(s, workspace_id, request.source, key, _iso(request.occurred_at), write))

        def work() -> WriteResponse:
            earlier = self._used_elsewhere(graph_name(workspace_id, other_branch), key)
            return earlier or self._change(graph_name(workspace_id, branch), record)

        return await self._locked(workspace_id, work)

    async def reset_demo(self, workspace_id: str) -> ResetResponse:
        if await self.branch(workspace_id) == "main":
            raise RefusedOnMain

        def work(s: Session) -> ResetResponse:
            keep = Label.SCHEMA_MIGRATION.value
            removed = s.rows(f"MATCH (n) WHERE NOT n:{keep} RETURN count(n) AS n")[0]["n"]
            if removed:
                with s.change():
                    s.rows(f"MATCH (n) WHERE NOT n:{keep} DETACH DELETE n")
                self._merge(s)
            return ResetResponse(workspace_id=workspace_id, removed_nodes=removed, commit=s.head() if removed else None)

        return await self._locked(workspace_id, lambda: self._change(graph_name(workspace_id, "demo"), work))

    # Reads

    async def recall(self, workspace_id: str, brand_id: str, query: RecallQuery) -> RecallResponse:
        branch = await self.branch(workspace_id)
        try:
            rows = await asyncio.to_thread(self._turing.run, graph_name(workspace_id, branch), lambda s: _recall_rows(s, brand_id))
        except GraphMissing:
            rows = RecallRows()
        return recall(branch, rows, query, self._rules)

    async def lineage(self, workspace_id: str, ad_id: str) -> LineageResponse | None:
        """Looks on the active branch first. Ads made before the switch to real accounts are still explained from the demo branch."""
        active = await self.branch(workspace_id)
        branches: tuple[Branch, ...] = ("demo", "main") if active == "demo" else ("main", "demo")
        for branch in branches:

            def read(s: Session, branch: Branch = branch) -> LineageResponse | None:
                return read_lineage(s, ad_id, branch)

            try:
                found = await asyncio.to_thread(self._turing.run, graph_name(workspace_id, branch), read)
            except GraphMissing:
                continue
            if found:
                return found
        return None

    async def grade_judge(self, workspace_id: str, sector: str, campaign_id: str) -> list[JudgeGrade]:
        branch = await self.branch(workspace_id)
        graph = graph_name(workspace_id, branch)
        try:
            ads, scores, outcomes = await asyncio.to_thread(self._turing.run, graph, lambda s: _judge_rows(s, campaign_id))
        except GraphMissing:
            return []
        grades = judge.grade(sector, ads, scores, outcomes, self._rules)
        if not grades:
            return []
        content = json.dumps([g.model_dump(by_alias=True) for g in grades], sort_keys=True)
        key = f"judge_grade:{campaign_id}:{hashlib.sha256(content.encode()).hexdigest()[:16]}"

        def work(s: Session) -> None:
            if _earlier_write(s, key) is None:
                source: Source = "real" if branch == "main" else "simulated"
                self._commit(s, workspace_id, source, key, _iso(datetime.now(UTC)), writes.judge_grades(campaign_id, grades))

        await self._locked(workspace_id, lambda: self._change(graph, work))
        return grades

    async def counts(self, workspace_id: str) -> GraphCounts:
        branch = await self.branch(workspace_id)

        def read(s: Session) -> tuple[dict[str, int], dict[str, int], list[str]]:
            nodes = s.rows("MATCH (n) RETURN labels(n)[0] AS name, count(n) AS n")
            edges = s.rows("MATCH (a)-[e]->(b) RETURN type(e) AS name, count(e) AS n")
            versions = s.rows(f"MATCH (m:{Label.SCHEMA_MIGRATION.value}) RETURN m.id AS id")
            return {r["name"]: r["n"] for r in nodes}, {r["name"]: r["n"] for r in edges}, sorted(r["id"] for r in versions)

        try:
            nodes, edges, versions = await asyncio.to_thread(self._turing.run, graph_name(workspace_id, branch), read)
        except GraphMissing:
            nodes, edges, versions = {}, {}, []
        return GraphCounts(
            workspace_id=workspace_id,
            branch=branch,
            schema_version=versions[-1] if versions else None,
            nodes=dict(sorted(nodes.items())),
            edges=dict(sorted(edges.items())),
            total_nodes=sum(nodes.values()),
            total_edges=sum(edges.values()),
            writes=nodes.get(Label.MEMORY_WRITE.value, 0),
        )


def _recall_rows(s: Session, brand_id: str) -> RecallRows:
    def ids_and(query: str) -> list[dict[str, Any]]:
        return s.rows(query, {"brand": brand_id})

    ads = {r["id"]: r["data"] for r in ids_and("MATCH (a:Ad) WHERE a.data.brandId = $brand RETURN a.id AS id, a.data AS data")}
    campaigns = {r["id"] for r in ids_and("MATCH (c:Campaign) WHERE c.data.brandId = $brand RETURN c.id AS id")}
    groups = {r["id"]: r["title"] for r in s.rows("MATCH (g:AudienceGroup) RETURN g.id AS id, g.title AS title")}
    raised = s.rows(
        "MATCH (j:JudgeScore)-[:RAISED]->(o:Objection) RETURN j.data.campaignId AS campaign, j.data.groupId AS group, o.title AS text"
    )
    phrases = s.rows("MATCH (a:Ad)-[e:USES_PHRASE]->(p:Phrase) RETURN a.id AS ad, e.data.version AS version, p.title AS text")
    return RecallRows(
        ads=ads,
        outcomes=[r["data"] for r in s.rows("MATCH (o:Outcome) RETURN o.data AS data")],
        published_ad_ids={r["id"] for r in s.rows("MATCH (a:Ad)-[:PUBLISHED_AS]->(p:PlatformAd) RETURN a.id AS id")},
        insights=[
            (r["id"], r["data"], r["at"])
            for r in ids_and("MATCH (i:Insight) WHERE i.data.brandId = $brand RETURN i.id AS id, i.data AS data, i.createdAt AS at")
        ],
        objections=[(groups.get(r["group"]) or "", r["text"]) for r in raised if r["campaign"] in campaigns],
        phrases=[(r["ad"], r["text"]) for r in phrases if r["ad"] in ads and r["version"] == ads[r["ad"]].get("version")],
        frameworks={r["key"] for r in s.rows("MATCH (f:Framework) RETURN f.data.key AS key") if r["key"]},
    )


def _judge_rows(s: Session, campaign_id: str) -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    params = {"campaign": campaign_id}
    ads = {r["id"]: r["data"] for r in s.rows("MATCH (a:Ad) WHERE a.data.campaignId = $campaign RETURN a.id AS id, a.data AS data", params)}
    scores = s.rows("MATCH (j:JudgeScore) WHERE j.data.campaignId = $campaign RETURN j.createdAt AS at, j.data AS data", params)
    outcomes = [r["data"] for r in s.rows("MATCH (o:Outcome) RETURN o.data AS data")]
    return ads, [r["data"] for r in sorted(scores, key=lambda r: r["at"])], [o for o in outcomes if o["adId"] in ads]

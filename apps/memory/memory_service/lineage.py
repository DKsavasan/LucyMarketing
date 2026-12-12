"""Reads one ad's full recipe back out of the graph."""

from itertools import pairwise
from typing import Any

from .models import Branch, LineageCommit, LineageEdge, LineageNode, LineageResponse
from .schema import Edge, Label
from .turing import Row, Session

_NODE = (
    "{v}.id AS {v}_id, labels({v})[0] AS {v}_label, {v}.title AS {v}_title, "
    "{v}.source AS {v}_source, {v}.createdAt AS {v}_at, {v}.data AS {v}_data"
)
_VERSIONED = {
    Edge.FROM_CONCEPT, Edge.USES, Edge.USES_FACT, Edge.USES_PHRASE, Edge.ANSWERS, Edge.USED_PROMPT, Edge.MADE_FROM, Edge.BASED_ON,
}  # fmt: skip
"""Edges that belong to one version of an ad. Older versions stay in the graph but not in the recipe."""
_HIDDEN = {Edge.RECORDED}


class _Recipe:
    def __init__(self, session: Session) -> None:
        self._session = session
        self.nodes: dict[str, LineageNode] = {}
        self.edges: dict[tuple[str, str, str], LineageEdge] = {}

    def _add_node(self, row: Row, v: str) -> str:
        id = str(row[f"{v}_id"])
        if id not in self.nodes:
            detail: dict[str, Any] = {**(row[f"{v}_data"] or {}), "source": row[f"{v}_source"], "createdAt": row[f"{v}_at"]}
            self.nodes[id] = LineageNode(id=id, label=str(row[f"{v}_label"]), title=row[f"{v}_title"] or "", detail=detail)
        return id

    def start(self, ad_id: str) -> bool:
        rows = self._session.rows(f"MATCH (a:{Label.AD.value} {{id: $id}}) RETURN {_NODE.format(v='a')}", {"id": ad_id})
        for row in rows:
            self._add_node(row, "a")
        return bool(rows)

    def follow(
        self, label: Label, ids: list[str], *, incoming: bool = False, only: set[Edge] | None = None, version: int | None = None
    ) -> None:
        """Adds every neighbour of these nodes, one step away."""
        if not ids:
            return
        pattern = f"(a:{label.value})<-[e]-(b)" if incoming else f"(a:{label.value})-[e]->(b)"
        rows = self._session.rows(
            f"MATCH {pattern} WHERE a.id IN $ids RETURN type(e) AS type, e.data AS edge, {_NODE.format(v='a')}, {_NODE.format(v='b')}",
            {"ids": ids},
        )
        for row in rows:
            type = Edge(row["type"])
            edge_version = (row["edge"] or {}).get("version")
            if type in _HIDDEN or (only is not None and type not in only):
                continue
            if type in _VERSIONED and version is not None and edge_version is not None and edge_version != version:
                continue
            near, far = self._add_node(row, "a"), self._add_node(row, "b")
            start, end = (far, near) if incoming else (near, far)
            self.edges.setdefault((start, type.value, end), LineageEdge(from_=start, to=end, type=type.value))

    def ids(self, label: Label) -> list[str]:
        return [n.id for n in self.nodes.values() if n.label == label.value]


def _commits(session: Session, recorded: list[tuple[Label, list[str]]]) -> list[LineageCommit]:
    found: dict[str, Row] = {}
    for label, ids in recorded:
        if ids:
            for row in session.rows(
                f"MATCH (w:{Label.MEMORY_WRITE.value})-[:{Edge.RECORDED.value}]->(n:{label.value}) WHERE n.id IN $ids "
                "RETURN w.id AS id, w.title AS title, w.createdAt AS at, w.data AS data",
                {"ids": ids},
            ):
                found[row["id"]] = row
    hashes = commit_hashes(session.history(), [r["data"]["parent"] for r in found.values()])
    rows = sorted(found.values(), key=lambda r: r["data"]["sequence"])
    return [LineageCommit(id=hashes.get(r["data"]["parent"], ""), at=r["at"], message=r["title"]) for r in rows]


def commit_hashes(history: list[str], parents: list[str]) -> dict[str, str]:
    """A commit cannot contain its own hash, so each write stores its parent's. The commit itself is the next one in history."""
    newer = {older: newer for newer, older in pairwise(history)}
    return {p: newer[p] for p in parents if p in newer}


def read_lineage(session: Session, ad_id: str, branch: Branch) -> LineageResponse | None:
    recipe = _Recipe(session)
    if not recipe.start(ad_id):
        return None
    version = recipe.nodes[ad_id].detail.get("version")
    recipe.follow(Label.AD, [ad_id], version=version)
    recipe.follow(Label.AD, [ad_id], incoming=True, only={Edge.SUPPORTED_BY})
    recipe.follow(Label.CONCEPT, recipe.ids(Label.CONCEPT), only={Edge.FOLLOWS, Edge.INSPIRED_BY, Edge.JUDGED})
    recipe.follow(Label.CAMPAIGN, recipe.ids(Label.CAMPAIGN), only={Edge.FOR})
    recipe.follow(Label.ASSET, recipe.ids(Label.ASSET))
    recipe.follow(Label.PLATFORM_AD, recipe.ids(Label.PLATFORM_AD))
    scores = recipe.ids(Label.JUDGE_SCORE)
    recipe.follow(Label.JUDGE_SCORE, scores)
    recipe.follow(Label.JUDGE_SCORE, scores, incoming=True, only={Edge.GAVE})
    earlier = [id for id in recipe.ids(Label.AD) if id != ad_id]
    recipe.follow(Label.AD, earlier, only={Edge.SCORED})
    return LineageResponse(
        ad_id=ad_id,
        branch=branch,
        nodes=list(recipe.nodes.values()),
        edges=list(recipe.edges.values()),
        commits=_commits(session, [(Label.AD, [ad_id]), (Label.CONCEPT, recipe.ids(Label.CONCEPT))]),
    )

"""The only module that talks to TuringDB. Synchronous: callers run it in a worker thread."""

import logging
import re
import threading
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager, suppress
from queue import Empty, LifoQueue
from typing import Any

from turingdb import TuringDB, TuringDBException

from .settings import Settings

log = logging.getLogger("memory.turing")

type Row = dict[str, Any]
type Params = Mapping[str, Any]

_CONNECTION_LOST = re.compile(
    r"connection (closed|reset|refused)|not connected|failed to connect|broken pipe|timed? ?out|failed to (send|receive)", re.IGNORECASE
)
_NOT_LOADED = re.compile(r"GRAPH_NOT_FOUND|not loaded", re.IGNORECASE)


class TuringUnavailable(Exception):
    """TuringDB did not answer. Safe to try again."""


class GraphMissing(Exception):
    """The graph has never been written to."""


class Session:
    """One connection pointed at one graph. Reads see the latest submitted commit."""

    def __init__(self, client: TuringDB, graph: str) -> None:
        self._client = client
        self.graph = graph

    def rows(self, query: str, params: Params | None = None) -> list[Row]:
        raw = self._client.query_raw(query, dict(params) if params else None)
        columns: dict[str, Sequence[Any]] = {k: v.tolist() if hasattr(v, "tolist") else v for k, v in raw["data"].items()}
        return [dict(zip(columns, values, strict=True)) for values in zip(*columns.values(), strict=True)]

    @contextmanager
    def change(self) -> Iterator[None]:
        """Everything inside becomes exactly one commit, or nothing does."""
        self._client.new_change()
        try:
            yield
            self._client.query_raw("CHANGE SUBMIT")
        except BaseException:
            with suppress(TuringDBException):
                self._client.query_raw("CHANGE DELETE")
            raise
        finally:
            with suppress(TuringDBException):
                self._client.set_change("main")

    def history(self) -> list[str]:
        """Commit hashes, newest first."""
        return [str(r["commit"]).removesuffix("(HEAD)") for r in self.rows("CALL db.history()")]

    def head(self) -> str:
        return str(self.rows("CALL db.history() YIELD commit RETURN commit LIMIT 1")[0]["commit"]).removesuffix("(HEAD)")

    def merge_dataparts(self) -> None:
        """Every commit adds a data part and reads touch them all; merging keeps reads fast. History is kept."""
        self._client.query_raw("MERGE_DATAPARTS")

    def drop_open_changes(self) -> int:
        """A change left open by a crashed writer would block merging for ever. Only call while holding the graph's write lock."""
        open_changes = [int(r["changeID"]) for r in self.rows("CHANGE LIST")]
        for change in open_changes:
            self._client.set_change(change)
            try:
                self._client.query_raw("CHANGE DELETE")
            finally:
                self._client.set_change("main")
        return len(open_changes)


class Turing:
    def __init__(self, settings: Settings) -> None:
        self._host, self._port = settings.turingdb_address
        self._token = settings.turingdb_auth_token.get_secret_value()
        self._timeout = settings.turingdb_timeout_seconds
        self._load_timeout = settings.turingdb_load_timeout_seconds
        self._idle: LifoQueue[TuringDB] = LifoQueue()
        self._slots = threading.BoundedSemaphore(settings.turingdb_connections)
        self._loaded: set[str] = set()
        self._load_lock = threading.Lock()

    def _connect(self) -> TuringDB:
        client = TuringDB(host=self._host, port=self._port, token=self._token)
        self._set_timeout(client, self._timeout)
        return client

    @staticmethod
    def _set_timeout(client: TuringDB, seconds: float) -> None:
        client.impl._inner.set_timeout(int(seconds * 1000))  # no public setter in 3.1; the default is to wait for ever

    def _ensure_loaded(self, client: TuringDB, graph: str, create: bool) -> None:
        if graph in self._loaded:
            return
        with self._load_lock:
            if graph in self._loaded:
                return
            known = {str(r["graphName"]): bool(r["isLoaded"]) for r in Session(client, graph).rows("LIST AVAILABLE GRAPHS")}
            if graph not in known:
                if not create:
                    raise GraphMissing(graph)
                client.create_graph(graph)
            elif not known[graph]:
                self._set_timeout(client, self._load_timeout)
                client.load_graph(graph, raise_if_loaded=False)
                self._set_timeout(client, self._timeout)
            self._loaded.add(graph)

    def run[T](self, graph: str, work: Callable[[Session], T], *, create: bool = False) -> T:
        """Runs `work` on a graph, loading it first. If the server went away it reconnects and runs `work` once more, so writes must
        check their own idempotency key inside `work`."""
        with self._slots:
            for last_try in (False, True):
                client: TuringDB | None = None
                try:
                    with suppress(Empty):
                        client = self._idle.get_nowait()
                    client = client or self._connect()
                    client.set_change("main")
                    self._ensure_loaded(client, graph, create)
                    client.set_graph(graph)
                    result = work(Session(client, graph))
                    self._idle.put(client)
                    return result
                except TuringDBException as error:
                    lost, unloaded = bool(_CONNECTION_LOST.search(str(error))), bool(_NOT_LOADED.search(str(error)))
                    if not lost and not unloaded:
                        if client is not None:
                            self._idle.put(client)
                        raise
                    self._forget()
                    if last_try:
                        raise TuringUnavailable(str(error)) from error
                    log.warning("TuringDB connection lost, reconnecting: %s", error)
                except BaseException:
                    if client is not None:
                        self._idle.put(client)
                    raise
        raise AssertionError("unreachable")

    def _forget(self) -> None:
        self._loaded.clear()
        with suppress(Empty):
            while True:
                self._idle.get_nowait()

    def ping(self) -> str | None:
        """None when TuringDB answers and accepts our token, otherwise what went wrong."""
        try:
            self.run("default", lambda s: s.rows("LIST GRAPH"))
            return None
        except (TuringUnavailable, TuringDBException, GraphMissing) as error:
            return str(error)

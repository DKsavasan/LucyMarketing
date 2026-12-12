"""The behaviour of TuringDB this service is built on. If an upgrade breaks one of these, the design has to change with it."""

import signal
import uuid

import pytest
from turingdb import TuringDB, TuringDBException

from .conftest import TuringServer
from .helpers import AWKWARD, TURING_TOKEN


def connect(server: TuringServer, graph: str) -> TuringDB:
    db = TuringDB(host="127.0.0.1", port=server.port, token=TURING_TOKEN)
    known = db.list_available_graphs()
    if graph in known:
        db.load_graph(graph, raise_if_loaded=False)
    else:
        db.create_graph(graph)
    db.set_graph(graph)
    return db


@pytest.fixture
def graph() -> str:
    return f"facts_{uuid.uuid4().hex}"


@pytest.mark.parametrize("sig", [signal.SIGTERM, signal.SIGKILL])
def test_only_submitted_changes_survive_a_restart(turing: TuringServer, graph: str, sig: signal.Signals) -> None:
    db = connect(turing, graph)
    db.new_change()
    db.query("CREATE (a:Ad {id: 'submitted'})")
    db.query("CHANGE SUBMIT")
    db.set_change("main")
    change = db.new_change()
    db.query("CREATE (a:Ad {id: 'branch'})")
    db.query("COMMIT")
    assert len(db.query("MATCH (a:Ad) RETURN a.id")) == 2

    turing.restart(sig)
    db = connect(turing, graph)
    assert db.query("MATCH (a:Ad) RETURN a.id")["a.id"].tolist() == ["submitted"]
    db.set_change(change)
    with pytest.raises(TuringDBException, match="CHANGE_NOT_FOUND"):
        db.query("MATCH (a:Ad) RETURN a.id")


def test_parameters_carry_any_text(turing: TuringServer, graph: str) -> None:
    db = connect(turing, graph)
    db.new_change()
    db.query(
        "UNWIND $rows AS r MERGE (a:Ad {id: r.id}) SET a.data = r.data",
        {"rows": [{"id": AWKWARD, "data": {"text": AWKWARD, "list": [AWKWARD]}}]},
    )
    db.query("CHANGE SUBMIT")
    db.set_change("main")
    raw = db.query_raw("MATCH (a:Ad {id: $id}) RETURN a.id, a.data", {"id": AWKWARD})["data"]
    assert raw["a.id"] == [AWKWARD]
    assert raw["a.data"] == [{"text": AWKWARD, "list": [AWKWARD]}]


def test_two_changes_can_create_the_same_node_twice(turing: TuringServer, graph: str) -> None:
    """Why every write goes through one lock per workspace."""
    connect(turing, graph)
    a, b = connect(turing, graph), connect(turing, graph)
    a.new_change(), b.new_change()
    a.query("MERGE (x:Ad {id: 'same'})"), b.query("MERGE (x:Ad {id: 'same'})")
    a.query("CHANGE SUBMIT"), b.query("CHANGE SUBMIT")
    a.set_change("main")
    assert len(a.query("MATCH (x:Ad) RETURN x.id")) == 2


def test_token_is_required(turing: TuringServer) -> None:
    for token in ("", "wrong"):
        with pytest.raises(TuringDBException, match="Unauthorized"):
            TuringDB(host="127.0.0.1", port=turing.port, token=token).query("LIST GRAPH")

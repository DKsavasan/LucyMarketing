import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from memory_service.app import create_app
from memory_service.settings import Settings

from .helpers import SERVICE_TOKEN, TURING_TOKEN, Api

ROOT = Path(__file__).resolve().parent.parent


class TuringServer:
    """A real TuringDB on a spare port with its own data folder."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self._sparsifier: subprocess.Popen[bytes] | None = None
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port: int = s.getsockname()[1]
        self._process: subprocess.Popen[bytes] | None = None

    def start(self) -> None:
        self.folder.mkdir(parents=True, exist_ok=True)
        with (self.folder.parent / "turingdb.log").open("ab") as log:
            self._process = subprocess.Popen(
                [
                    str(Path(sys.executable).parent / "turingdb"),
                    "start",
                    "-i",
                    "127.0.0.1",
                    "-p",
                    str(self.port),
                    "-turing-dir",
                    str(self.folder),
                    "-auth-on",
                ],
                stdin=subprocess.PIPE,  # it quits when stdin ends
                stdout=log,
                stderr=log,
                env={**os.environ, "TURINGDB_AUTH_TOKEN": TURING_TOKEN, "HOME": str(self.folder.parent)},
            )
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline and self._process.poll() is None:
            try:
                socket.create_connection(("127.0.0.1", self.port), 0.5).close()
                return
            except OSError:
                time.sleep(0.05)
        log_tail = (self.folder.parent / "turingdb.log").read_text(errors="replace")[-1500:]
        raise RuntimeError(f"TuringDB did not start (exit code {self._process.poll()}):\n{log_tail}")

    def keep_small(self) -> None:
        """Without this the suite writes more than 50 GB, see sparsify.py."""
        self._sparsifier = subprocess.Popen([sys.executable, "-m", "memory_service.sparsify", str(self.folder), "--every", "0.5"], cwd=ROOT)

    def close(self) -> None:
        self.stop()
        if self._sparsifier:
            self._sparsifier.terminate()
            self._sparsifier.wait(20)

    def stop(self, sig: signal.Signals = signal.SIGTERM) -> None:
        if self._process:
            self._process.send_signal(sig)
            self._process.wait(20)
            self._process = None

    def restart(self, sig: signal.Signals = signal.SIGTERM) -> None:
        self.stop(sig)
        self.start()


@pytest.fixture(scope="session")
def turing() -> Iterator[TuringServer]:
    scratch = ROOT / ".data" / "tests"
    scratch.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=scratch) as folder:
        server = TuringServer(Path(folder) / "turing")
        server.start()
        server.keep_small()
        yield server
        server.close()


def make_settings(port: int, **changes: object) -> Settings:
    values: dict[str, object] = {
        "memory_service_token": SERVICE_TOKEN,
        "turingdb_auth_token": TURING_TOKEN,
        "turingdb_url": f"http://127.0.0.1:{port}",
        "memory_embed_warm": False,
    }
    return Settings.model_validate(values | changes)


@pytest.fixture
def api(turing: TuringServer) -> Iterator[Api]:
    with TestClient(create_app(make_settings(turing.port))) as client:
        yield Api(client)

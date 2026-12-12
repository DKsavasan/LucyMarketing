import os
import time
from pathlib import Path

import pytest

from memory_service.sparsify import Sparsifier, sparsify_file

MB = 2**20


@pytest.mark.parametrize(
    "content",
    [
        b"start" + bytes(4 * MB),
        bytes(3 * MB) + b"end",
        bytes(MB + 5000) + b"middle" + bytes(MB + 777),
        bytes(2 * MB),
        os.urandom(MB),
        b"a" * 4096 + bytes(4096) + b"b" * 4096 + bytes(MB),
    ],
)
def test_contents_stay_the_same(tmp_path: Path, content: bytes) -> None:
    file = tmp_path / "page"
    file.write_bytes(content)
    freed = sparsify_file(file)
    assert file.read_bytes() == content
    assert (freed > 0) == (bytes(4096) in content)
    assert file.stat().st_blocks * 512 <= len(content) - freed + 64 * 1024
    assert sparsify_file(file) == 0 or freed < len(content) * 0.1


def test_only_finished_commits_are_touched(tmp_path: Path) -> None:
    commit = tmp_path / "graphs" / "g" / "commits" / "1"
    commit.mkdir(parents=True)
    (commit / "labels").write_bytes(bytes(2 * MB))
    sparsifier = Sparsifier(tmp_path, settle_seconds=0.3)
    assert sparsifier.sweep() == 0
    time.sleep(0.4)
    assert sparsifier.sweep() == 2 * MB
    assert sparsifier.sweep() == 0

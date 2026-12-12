"""Gives back the empty space inside TuringDB's files.

TuringDB 3.1 writes every file of every commit in 1 MB pages, so a 50 KB commit takes 30 to 80 MB on disk, nearly all of it
zeros. This watcher turns those zeros into holes. The files read back exactly the same, and only commits that have been
finished for a few seconds are touched. Runs beside TuringDB, on the same disk.
"""

import argparse
import ctypes
import ctypes.util
import fcntl
import logging
import os
import signal
import struct
import sys
import threading
import time
from collections.abc import Iterator
from io import FileIO
from pathlib import Path

log = logging.getLogger("memory.sparsify")

_MAC_PUNCH_HOLE = 99
_LINUX_KEEP_SIZE_PUNCH_HOLE = 0x01 | 0x02
_SMALLEST_FILE = 64 * 1024
_PAGE = 2**20


def _punch(fd: int, offset: int, length: int) -> None:
    if sys.platform == "darwin":
        fcntl.fcntl(fd, _MAC_PUNCH_HOLE, struct.pack("=IIqq", 0, 0, offset, length))
        return
    libc = ctypes.CDLL(ctypes.util.find_library("c"), use_errno=True)
    if libc.fallocate(fd, _LINUX_KEEP_SIZE_PUNCH_HOLE, ctypes.c_longlong(offset), ctypes.c_longlong(length)) != 0:
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code))


def sparsify_file(path: Path) -> int:
    """Returns how many bytes were given back."""
    stat = path.stat()
    if stat.st_size < _SMALLEST_FILE or stat.st_blocks * 512 < stat.st_size * 0.9:
        return 0
    freed = 0
    with path.open("r+b", buffering=0) as file:
        for offset, length in _empty_ranges(file, stat.st_size, max(stat.st_blksize, 4096)):
            _punch(file.fileno(), offset, length)
            freed += length
    return freed


def _empty_ranges(file: FileIO, size: int, block: int) -> Iterator[tuple[int, int]]:
    """Whole blocks of zeros, joined into ranges. Reads a page at a time because most pages are either full or empty."""
    empty_page, empty_block = bytes(_PAGE), bytes(block)
    start = end = 0
    for page_offset in range(0, size, _PAGE):
        page = os.pread(file.fileno(), _PAGE, page_offset)
        if page == empty_page:
            found = [(page_offset, page_offset + _PAGE)]
        else:
            found = [
                (page_offset + i, page_offset + i + block)
                for i in range(0, len(page) - block + 1, block)
                if page[i : i + block] == empty_block
            ]
        for a, b in found:
            if a != end:
                if end > start:
                    yield start, end - start
                start = a
            end = b
    if end > start:
        yield start, end - start


class Sparsifier:
    def __init__(self, turing_dir: Path, settle_seconds: float = 3.0) -> None:
        self._graphs = turing_dir / "graphs"
        self._settle = settle_seconds
        self._done: set[Path] = set()

    def sweep(self) -> int:
        freed = 0
        for folder in [*self._graphs.glob("*/commits/*"), *self._graphs.glob("*/dataparts/*")]:
            if folder in self._done or not folder.is_dir():
                continue
            files = [f for f in folder.iterdir() if f.is_file()]
            if not files or time.time() - max(f.stat().st_mtime for f in files) < self._settle:
                continue
            freed += sum(sparsify_file(f) for f in files)
            self._done.add(folder)
        return freed


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("turing_dir", type=Path)
    parser.add_argument("--every", type=float, default=2.0, help="seconds between sweeps")
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    sparsifier = Sparsifier(args.turing_dir, 0 if args.once else 3.0)
    if args.once:
        log.info("freed %d MB", sparsifier.sweep() // 2**20)
        return
    stop = threading.Event()
    for name in (signal.SIGTERM, signal.SIGINT):
        signal.signal(name, lambda *_: stop.set())
    while not stop.wait(args.every):
        try:
            sparsifier.sweep()
        except OSError as error:
            log.warning("could not free space: %s", error)


if __name__ == "__main__":
    main()

import logging
import threading
from typing import Any

import numpy as np

from .settings import Settings

log = logging.getLogger("memory.embed")


class Embedder:
    """Multilingual sentence vectors on the CPU. The model loads on first use."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._lock = threading.Lock()
        self._model: Any = None

    def warm(self) -> None:
        try:
            self.embed(["warm up"])
        except Exception:
            log.exception("could not load the embedding model; it will be tried again on the next request")

    def embed(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        with self._lock:
            if self._model is None:
                from fastembed import TextEmbedding

                self._model = TextEmbedding(
                    self._settings.memory_embed_model,
                    cache_dir=self._settings.memory_embed_cache_dir,
                    threads=self._settings.memory_embed_threads,
                )
            vectors = np.array(list(self._model.embed(texts)), dtype=np.float64)
        lengths = np.linalg.norm(vectors, axis=1, keepdims=True)
        normalised: list[list[float]] = np.round(vectors / np.where(lengths == 0, 1, lengths), 7).tolist()
        return normalised

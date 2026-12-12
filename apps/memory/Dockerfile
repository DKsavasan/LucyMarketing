# Two images from one lock file, so TuringDB in production is the same version as in development:
#   --target turingdb  the database, with its data on a volume at /data
#   --target service   the memory service (default)
FROM python:3.12-slim-bookworm AS base
COPY --from=ghcr.io/astral-sh/uv:0.11.19 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-dev
COPY memory_service ./memory_service

FROM base AS turingdb
COPY turingdb.sh ./
ENV TURINGDB_DIR=/data/turing TURINGDB_BIND=0.0.0.0 TURINGDB_PORT=6666
EXPOSE 6666
CMD ["bash", "turingdb.sh"]

FROM base AS service
ENV MEMORY_EMBED_CACHE_DIR=/app/models MEMORY_SERVICE_HOST=0.0.0.0 PORT=8790
# The embedding model is part of the image, so a restart never waits for a download.
RUN MEMORY_SERVICE_TOKEN=build TURINGDB_AUTH_TOKEN=build .venv/bin/python -c "from memory_service.embed import Embedder; from memory_service.settings import Settings; Embedder(Settings()).embed(['ready'])"
RUN useradd --system --no-create-home memory && chown -R memory /app/models
USER memory
EXPOSE 8790
CMD ["sh", "-c", "exec .venv/bin/uvicorn memory_service.app:from_env --factory --host \"$MEMORY_SERVICE_HOST\" --port \"$PORT\" --no-access-log"]

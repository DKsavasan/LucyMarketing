from urllib.parse import urlparse

from pydantic import BaseModel, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class LearningRules(BaseModel):
    """How results turn into lessons. Tunable through MEMORY_RULES__<NAME>."""

    prior_weight: float = 1.0
    """Imaginary average ads added to every trait, so a small sample is pulled towards 1."""
    margin: float = 0.05
    """How far from average a trait must be before it is called winning or losing."""
    min_ads: int = 2
    provisional_weight: float = 0.75
    """Weight of a result whose numbers can still change."""
    other_platform_weight: float = 0.25
    other_audience_weight: float = 0.5
    other_goal_weight: float = 0.5
    judge_prior_comparisons: float = 10.0
    """Imaginary coin flips added to the judge's record, so its trust moves slowly away from 0.5."""
    short_video_seconds: float = 10
    long_video_seconds: float = 20
    short_text_words: int = 20
    long_text_words: int = 50


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_nested_delimiter="__", extra="ignore")

    memory_service_token: SecretStr
    turingdb_auth_token: SecretStr
    turingdb_url: str = "http://127.0.0.1:6666"
    turingdb_timeout_seconds: float = 10
    """Keep it short: the SDK holds Python's global lock while it waits, so a hung server stops the whole service for this long."""
    turingdb_load_timeout_seconds: float = 120
    turingdb_connections: int = 8

    memory_allow_simulated_on_main: bool = False
    """Off: simulated rows always land on the demo graph, whatever branch is active."""
    memory_merge_every: int = 50
    """Writes to one graph between merges of its data parts, which keeps reads fast."""

    memory_embed_model: str = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    memory_embed_cache_dir: str = ".data/models"
    memory_embed_threads: int = 2
    memory_embed_warm: bool = True
    memory_embed_max_batch: int = 256

    memory_rules: LearningRules = LearningRules()

    @field_validator("memory_service_token", "turingdb_auth_token")
    @classmethod
    def not_blank(cls, value: SecretStr) -> SecretStr:
        if not value.get_secret_value().strip():
            raise ValueError("must be set")
        return value

    @property
    def turingdb_address(self) -> tuple[str, int]:
        parsed = urlparse(self.turingdb_url if "://" in self.turingdb_url else f"tcp://{self.turingdb_url}")
        return parsed.hostname or "127.0.0.1", parsed.port or 6666

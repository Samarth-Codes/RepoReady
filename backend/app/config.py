from ipaddress import IPv4Address, IPv6Address
from typing import Literal

from pydantic import Field, PostgresDsn, RedisDsn, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: PostgresDsn
    redis_url: RedisDsn
    app_env: Literal["development", "test", "staging", "production"] = "production"
    allowed_frontend_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]

    @field_validator("allowed_frontend_origins")
    @classmethod
    def trusted_origins(cls, origins):
        if any("*" in origin or origin == "null" for origin in origins):
            raise ValueError("Credentialed requests require explicit origins")
        return origins

    # Only the gateway of the loopback-published Compose network is trusted.
    development_gateway: IPv4Address | IPv6Address | None = None
    pool_size: int = Field(6, ge=1, le=32)
    pool_overflow: int = Field(4, ge=0, le=16)
    ip_rpm: int = Field(600, ge=1)
    account_rpm: int = Field(120, ge=1)
    user_analyses: int = Field(10, ge=1)
    user_learning: int = Field(60, ge=1)
    user_interviews: int = Field(12, ge=1)
    queue_capacity: int = Field(24, ge=1, le=500)
    cache_seconds: int = Field(900, ge=1, le=86400)
    projection_concurrency: int = Field(2, ge=1, le=16)
    provider_concurrency: int = Field(2, ge=1, le=16)
    gemini_free_tier: bool = False
    ai_daily_cents: int = Field(0, ge=0, le=100000)
    ai_cents_per_million: int = Field(0, ge=0, le=1000000)
    metrics_token: SecretStr | None = None
    github_token: SecretStr | None = None
    github_client_id: str = ""
    github_client_secret: SecretStr | None = None
    oauth_callback_url: str = "http://127.0.0.1:8000/api/v1/auth/callback"
    frontend_url: str = "http://127.0.0.1:3000"
    session_hours: int = Field(default=24, ge=1, le=168)
    ai_provider: Literal["mock", "gemini"] = "mock"
    ai_api_key: SecretStr | None = None
    ai_model: str = Field(default="gemini-3.8-flash", pattern=r"^gemini-[a-zA-Z0-9_.-]{1,80}$")
    ai_daily_requests: int = Field(default=0, ge=0, le=100000)
    ai_daily_tokens: int = Field(default=0, ge=0, le=1000000000)
    ai_max_input_tokens: int = Field(default=16000, ge=1, le=64000)
    ai_max_output_tokens: int = Field(default=2048, ge=1, le=8192)
    ai_timeout: int = Field(default=30, ge=1, le=60)
    ai_retries: int = Field(default=1, ge=0, le=3)


settings = Settings()

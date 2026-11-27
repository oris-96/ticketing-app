"""All configuration comes from environment variables (12-factor style).

Locally the defaults just work. In the cloud you'll override these with
environment variables, SSM Parameter Store, or Secrets Manager.
"""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET = "dev-only-change-me"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"  # "development" or "production"
    app_name: str = "Ticketing API"
    app_version: str = "1.0.0"

    # SQLite by default so the app runs with zero setup.
    # Postgres example: postgresql+psycopg://tickets:tickets@localhost:5432/tickets
    database_url: str = "sqlite:///./tickets.db"

    jwt_secret: str = DEV_SECRET
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60

    # Comma-separated list of allowed browser origins for CORS.
    cors_origins: str = "http://localhost:5500,http://127.0.0.1:5500"

    log_level: str = "INFO"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() == "production"


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.is_production and settings.jwt_secret == DEV_SECRET:
        raise RuntimeError("JWT_SECRET must be set to a real secret when APP_ENV=production")
    return settings

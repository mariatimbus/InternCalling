"""Credential-free provider switches. All supported providers must be explicit."""

import json
from pathlib import Path

from pydantic import BaseModel, ConfigDict

PROVIDERS = Path(__file__).with_name("sources") / "providers.json"


class ProviderConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)

    greenhouse: bool
    lever: bool
    smartrecruiters: bool
    # Newer providers default off so older switch files stay valid.
    ashby: bool = False
    arbeitnow: bool = False
    careers: bool = False

    def enabled(self, provider: str) -> bool:
        return self.model_dump()[provider]


def load_providers(path: Path = PROVIDERS) -> ProviderConfig:
    return ProviderConfig.model_validate(load_config_json(path))


def load_config_json(path: Path) -> object:
    """Read a config file without letting duplicate keys silently override approvals."""

    def unique_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
        values = dict(pairs)
        if len(values) != len(pairs):
            raise ValueError("duplicate source configuration key")
        return values

    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_keys)

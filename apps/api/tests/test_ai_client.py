"""Optional AI transport contracts: strict structured JSON and deterministic fallback."""

import json

import httpx
import pytest

from opportunity_api.ai.client import AIInvalidOutput, AIUnavailable, OllamaClient
from opportunity_api.ai.schemas import CVExtraction
from opportunity_api.matching import OllamaEmbedder
from tests.test_cv_extraction import output


def client_for(handler):
    return OllamaClient(
        "http://localhost:11434", client=httpx.Client(transport=httpx.MockTransport(handler))
    )


def test_generate_sends_schema_and_rejects_partial_or_unknown_fields():
    requests = []

    def handler(request):
        requests.append(json.loads(request.content))
        return httpx.Response(200, json={"done": True, "response": json.dumps(output())})

    result = client_for(handler).generate("fixture-model", "Synthetic CV", CVExtraction)
    assert result.university.value == "Fixture University"
    assert requests[0]["stream"] is False
    assert requests[0]["think"] is False
    assert requests[0]["format"]["additionalProperties"] is False
    for value in [
        {"skills": []},
        {**output(), "invented": True},
        {**output(), "graduation_year": {"value": "2027", "evidence": "2027"}},
    ]:
        with pytest.raises(AIInvalidOutput):
            client_for(
                lambda request, value=value: httpx.Response(
                    200, json={"done": True, "response": json.dumps(value)}
                )
            ).generate("fixture-model", "CV", CVExtraction)


@pytest.mark.parametrize(
    "payload", [{}, {"done": False, "response": "{}"}, {"done": True, "response": "bad json"}]
)
def test_incomplete_generation_rejected(payload):
    with pytest.raises(AIInvalidOutput):
        client_for(lambda request: httpx.Response(200, json=payload)).generate(
            "fixture-model", "CV", CVExtraction
        )


def test_health_and_model_offline_are_controlled():
    assert client_for(lambda request: httpx.Response(200, json={"models": []})).healthy()

    def offline(request):
        raise httpx.ConnectError("synthetic offline fixture")

    client = client_for(offline)
    assert client.healthy() is False
    with pytest.raises(AIUnavailable):
        client.generate("fixture-model", "CV", CVExtraction)
    for url in [
        "",
        "https://user:password@localhost",
        "http://localhost/path",
        "file:///tmp/model",
    ]:
        with pytest.raises(AIUnavailable):
            OllamaClient(url)


@pytest.mark.parametrize(
    "url",
    ["http://localhost:abc", "http://localhost:65536", "http://localhost:0", "http://[::1"],
)
def test_invalid_endpoint_is_rejected_before_request(url):
    with pytest.raises(AIUnavailable, match="not configured"):
        OllamaClient(url)


def test_httpx_invalid_url_during_request_is_unavailable():
    def handler(request):
        raise httpx.InvalidURL("synthetic transport error")

    with pytest.raises(AIUnavailable):
        client_for(handler).generate("fixture-model", "CV", CVExtraction)


@pytest.mark.parametrize("inject_client", [True, False])
@pytest.mark.parametrize("status, error", [(200, AIInvalidOutput), (503, AIUnavailable)])
def test_malformed_http_body_and_service_error_are_distinct(
    monkeypatch, inject_client, status, error
):
    def handler(request):
        return httpx.Response(status, content=b"not JSON")

    if inject_client:
        client = client_for(handler)
    else:
        real_client = httpx.Client

        def mocked_client(**options):
            assert options["follow_redirects"] is False
            assert options["trust_env"] is False
            return real_client(transport=httpx.MockTransport(handler), **options)

        monkeypatch.setattr(httpx, "Client", mocked_client)
        client = OllamaClient("http://localhost:11434")

    with pytest.raises(error):
        client.generate("fixture-model", "CV", CVExtraction)


@pytest.mark.parametrize("vector", [[], [True], [float("nan")], ["1"], [None]])
def test_invalid_embedding_values_never_enter_matching(vector):
    class Fake:
        def post(self, url, json):
            return type(
                "R",
                (),
                {
                    "raise_for_status": lambda self: None,
                    "json": lambda self: {"embeddings": [vector]},
                },
            )()

    assert (
        OllamaEmbedder("http://localhost:11434", "fixture-model", client=Fake()).embed(["fixture"])
        is None
    )


def test_embed_uses_current_api_contract():
    def handler(request):
        assert request.url.path == "/api/embed"
        assert json.loads(request.content)["truncate"] is False
        return httpx.Response(200, json={"embeddings": [[0.1, 0.2]]})

    assert client_for(handler).embed("fixture-model", ["one", "two"]) == [[0.1, 0.2], [0.1, 0.2]]


def test_v1_urls_use_the_openai_compatible_chat_api_with_a_key():
    from pydantic import BaseModel

    class Out(BaseModel):
        summary: str

    seen = {}

    def handler(request):
        seen.update(
            url=str(request.url),
            auth=request.headers.get("authorization"),
            body=json.loads(request.content),
        )
        content = json.dumps({"summary": "ok"})
        return httpx.Response(
            200, json={"choices": [{"finish_reason": "stop", "message": {"content": content}}]}
        )

    model = OllamaClient(
        "https://gateway.example/v1",
        api_key="k",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    assert model.generate_json("m", "system", "prompt", Out).summary == "ok"
    assert seen["url"] == "https://gateway.example/v1/chat/completions"
    assert seen["auth"] == "Bearer k"
    assert seen["body"]["reasoning_effort"] == "none"
    assert seen["body"]["response_format"]["json_schema"]["schema"]["required"] == ["summary"]

    def cut_off(request):
        return httpx.Response(
            200, json={"choices": [{"finish_reason": "length", "message": {"content": '{"summ'}}]}
        )

    truncated = OllamaClient(
        "https://gateway.example/v1", client=httpx.Client(transport=httpx.MockTransport(cut_off))
    )
    with pytest.raises(AIInvalidOutput):
        truncated.generate_json("m", "s", "p", Out)

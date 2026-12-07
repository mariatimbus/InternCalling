"""Translate active non-English postings to English and store the text on the row.

The employer text stays authoritative: the translation is bound to it by
translated_hash and shows only while the source is unchanged. Without a model
(the URL unset or down) nothing changes and the original text keeps showing.

Run: python -m opportunity_api.ingestion.translate --apply --allow-hosted \
         --ollama-url http://127.0.0.1:11434 --model qwen2.5:7b
"""

import argparse
import os
import re
import sys

import httpx
from sqlalchemy import select

from opportunity_api.catalog_presentation import clean_ats_markers, source_hash
from opportunity_api.models import Opportunity

from .database import explicit_database_url, ingestion_session

WORDS = {
    "English": set(
        (
            "the and you your with for our are will have from this that "
            "we in to of a an is be on as at or by it"
        ).split()
    ),
    "German": set(
        (
            "und der die das du deine dein wir mit für von auf eine ein einer einen im den dem "
            "dich sich sie bei ist als wirst kannst unsere zum des nicht oder auch hast"
        ).split()
    ),
    "French": set(
        (
            "et les des vous nous votre vos pour une dans est avec notre au aux du qui que sur "
            "cette rejoindre le la un en ou ce nos sont plus"
        ).split()
    ),
    "Dutch": set(
        (
            "en je jij jouw wij onze voor een het van met bij deze zijn als naar aan op om te "
            "ook hebt ons wordt zoek werk dit kan wat niet de"
        ).split()
    ),
}
CODES = {"English": "en", "German": "de", "French": "fr", "Dutch": "nl"}


def source_language(title: str, text: str) -> str:
    words = re.findall(r"[^\W\d_]+", text.lower())
    scores = {
        language: sum(word in vocabulary for word in words)
        for language, vocabulary in WORDS.items()
    }
    language = max(scores, key=scores.get)
    if language == "English":
        if re.search(r"Werkstudent|Praktik|Elektrotechnik", title, re.I):
            return "German"
        if re.search(r"stagiair|meewerk|afstudeer", title, re.I):
            return "Dutch"
        if re.search(r"\bstage\b|\bstagiaire\b|ingénieur|recherche|développeur", title, re.I):
            return "French"
    return language


def translate(
    client: httpx.Client, model: str, title: str, text: str, language: str
) -> tuple[str, str]:
    source = translation_source(
        clean_ats_markers(title) + "\n\n" + clean_ats_markers(text), language
    )
    prompt = (
        f"You are a professional {language} ({CODES[language]}) to English (en) translator. "
        f"Accurately convey the meaning and nuances of the original {language} text "
        "while adhering to English grammar, vocabulary, and cultural sensitivities. "
        "Produce only the English translation, without any additional explanations or commentary. "
        f"Please translate the following {language} text into English:\n\n\n{source}"
    )
    response = client.post(
        "/api/chat",
        json={
            "model": model,
            "stream": False,
            "messages": [{"role": "user", "content": prompt}],
            "options": {"temperature": 0, "num_ctx": 8192, "num_predict": 8192, "num_thread": 8},
        },
    )
    response.raise_for_status()
    result = response.json()
    if not result.get("done") or result.get("done_reason") == "length":
        raise ValueError("Incomplete translation")
    output = result["message"]["content"].strip()
    first, separator, rest = output.partition("\n")
    first = first.strip().strip("*")
    if (
        not separator
        or not first.strip()
        or not rest.strip()
        or not 0.4 < len(output) / max(1, len(source)) < 2.5
    ):
        raise ValueError("Translation failed completeness validation")
    urls = {url.rstrip(".,;)") for url in re.findall(r"https?://[^\s<>]+", source)}
    translated_urls = {url.rstrip(".,;)") for url in re.findall(r"https?://[^\s<>]+", output)}
    if not urls.issubset(translated_urls):
        raise ValueError("Translation changed a source link")
    if source_language(title, title) == "English":
        first = title
    if re.search(r"Werkstudent", title, re.I) and not re.search(r"working student", first, re.I):
        if re.search(r"Praktik", title, re.I):
            first = "Working Student / " + first
        elif re.search(r"\b(?:student|intern(?:ship)?)\b", first, re.I):
            first = re.sub(r"\b(?:student|intern(?:ship)?)\b", "Working Student", first, flags=re.I)
        else:
            first = "Working Student — " + first
    return first.strip().strip("*"), rest.strip()


def translation_source(text: str, language: str) -> str:
    # These contract types must not be conflated by the translation model.
    text = re.sub(
        r"\bWerkstudent(?:[/:*]?in(?:nen)?|en|innen)?\b", "Working Student", text, flags=re.I
    )
    if language == "German":
        text = re.sub(r"\bKI\b", "AI", text)
    if language == "French":
        text = re.sub(r"\bIA\b", "AI", text)
    if language in {"French", "Dutch"}:
        text = re.sub(r"\bstage\b", "Internship", text, flags=re.I)
    return text


DEFAULT_LIMIT = 40


def translate_postings(session, client: httpx.Client, model: str, *, limit, dry_run=False):
    """Translate rows whose stored English text is missing or stale (the source changed).

    An English row gets its hash with no English text, so later runs skip it.
    """
    counts = {"translated": 0, "english": 0, "failed": 0}
    session.expire_on_commit = False  # rows keep their values; no reload per row
    rows = session.scalars(
        select(Opportunity)
        .where(Opportunity.is_active)
        .order_by(Opportunity.posted_at.desc().nullslast())
    ).all()
    for row in rows:
        if counts["translated"] + counts["failed"] >= limit:
            break
        digest = source_hash(row.title, row.description)
        if row.translated_hash == digest:
            continue
        text = row.description or ""
        language = source_language(row.title, text)
        if language == "English":
            counts["english"] += 1
            if not dry_run:
                row.title_en, row.description_en, row.translated_hash = None, None, digest
                session.commit()
            continue
        print(f"{language}: {row.title}", flush=True)
        if dry_run:
            counts["translated"] += 1
            continue
        # A model call takes ~45 s: hold no transaction meanwhile, or the pooler drops it.
        session.commit()
        try:
            title, description = translate(client, model, row.title, text, language)
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            counts["failed"] += 1
            reason = str(exc) if isinstance(exc, ValueError) else type(exc).__name__
            print(f"  Failed ({reason}); the original keeps showing.", flush=True)
            continue
        row.title_en, row.description_en, row.translated_hash = title[:255], description, digest
        session.commit()  # per row: a later failure keeps the work already done
        counts["translated"] += 1
        print(f"  Ready: {title}", flush=True)
    return counts


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="list what would be translated")
    mode.add_argument("--apply", action="store_true", help="translate and store")
    parser.add_argument("--allow-hosted", action="store_true", help="acknowledge hosted apply")
    parser.add_argument("--ollama-url", default=os.environ.get("OLLAMA_API_URL", ""))
    parser.add_argument("--model", default=os.environ.get("TRANSLATE_MODEL", "qwen2.5:7b"))
    parser.add_argument(
        "--limit", type=int, default=DEFAULT_LIMIT, choices=range(1, 501), metavar="1-500"
    )
    args = parser.parse_args(argv)
    if not args.ollama_url and not args.dry_run:
        print("No model URL (--ollama-url or OLLAMA_API_URL); nothing translated.")
        return 0
    key = os.environ.get("OLLAMA_API_KEY", "")
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    with (
        ingestion_session(
            explicit_database_url(), dry_run=args.dry_run, allow_hosted=args.allow_hosted
        ) as session,
        httpx.Client(
            base_url=args.ollama_url or "http://127.0.0.1:11434", headers=headers, timeout=300
        ) as client,
    ):
        counts = translate_postings(
            session, client, args.model, limit=args.limit, dry_run=args.dry_run
        )
    print(" ".join(f"{key}={value}" for key, value in counts.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())

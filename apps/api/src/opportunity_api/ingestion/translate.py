"""Translate active non-English postings to English and store the text on the row.

The employer text stays authoritative: the translation is bound to it by
translated_hash and shows only while the source is unchanged. Without a model
(the URL unset or down) nothing changes and the original text keeps showing.

A run stops after --max-minutes so it ends before the workflow step's timeout.
Postings that failed validation before are retried only after the others.

Run: python -m opportunity_api.ingestion.translate --apply --allow-hosted \
         --ollama-url http://127.0.0.1:11434 --model qwen2.5:7b
"""

import argparse
import hashlib
import os
import re
import sys
import time

import httpx
from sqlalchemy import func, select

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
    "Italian": set(
        (
            "il lo gli della delle dei degli nel nella nelle con per una è che di da sono "
            "siamo nostro nostra nostri tuo tua tuoi lavorerai cerchiamo anche più ed alla"
        ).split()
    ),
    "Spanish": set(
        (
            "el los las del y con para por una es que de en su sus nuestro nuestra nuestros "
            "tu tus como al más buscamos equipo serás trabajarás"
        ).split()
    ),
    "Portuguese": set(
        (
            "o os as do da dos das e com para por uma um é que de em no na nossa nosso "
            "nossos você seu sua como ao mais buscamos equipe será"
        ).split()
    ),
    "Romanian": set(
        (
            "și cu pentru de la în pe un o este care din echipa echipei noastră nostru vei "
            "sunt sau ai ale prin într"
        ).split()
    ),
    "Swedish": set(
        (
            "och att det som en ett är för med på av till vi du din ditt dina våra vår har "
            "inom kommer söker"
        ).split()
    ),
    "Polish": set(
        (
            "i w na z do się nie jest że oraz dla jak po od przez lub naszego naszej naszym "
            "będziesz pracy zespołu szukamy"
        ).split()
    ),
}
CODES = {
    "English": "en",
    "German": "de",
    "French": "fr",
    "Dutch": "nl",
    "Italian": "it",
    "Spanish": "es",
    "Portuguese": "pt",
    "Romanian": "ro",
    "Swedish": "sv",
    "Polish": "pl",
}
# No known language's words appear: the text is not assumed to be English.
UNKNOWN = "Unknown"


def source_language(title: str, text: str) -> str:
    words = re.findall(r"[^\W\d_]+", text.lower())
    scores = {
        language: sum(word in vocabulary for word in words)
        for language, vocabulary in WORDS.items()
    }
    language = max(scores, key=scores.get)
    if not scores[language]:
        language = UNKNOWN
    if language in {"English", UNKNOWN}:
        if re.search(r"Werkstudent|Praktik|Elektrotechnik", title, re.I):
            return "German"
        if re.search(r"stagiair|meewerk|afstudeer", title, re.I):
            return "Dutch"
        if re.search(r"\bstage\b|\bstagiaire\b|ingénieur|recherche|développeur", title, re.I):
            return "French"
        if re.search(r"stagista|tirocini", title, re.I):
            return "Italian"
        if re.search(r"prácticas|becari[oa]", title, re.I):
            return "Spanish"
        if re.search(r"estágio|estagiári[oa]", title, re.I):
            return "Portuguese"
        if re.search(r"practică|stagiar\b", title, re.I):
            return "Romanian"
        if re.search(r"praktyk|staż", title, re.I):
            return "Polish"
        if re.search(r"examensarbete|sommarjobb", title, re.I):
            return "Swedish"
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
            "think": False,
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
    # A title with no word of any language is a role name already readable in English.
    if source_language(title, title) in {"English", UNKNOWN}:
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
    if language in {"French", "Dutch", "Italian"}:
        text = re.sub(r"\bstage\b", "Internship", text, flags=re.I)
    return text


DEFAULT_LIMIT = 40
# Under the workflow step's 15 minutes: the last call may still take up to the
# client's 300 s timeout after the budget is spent.
DEFAULT_MAX_MINUTES = 9


def failed_marker(digest: str) -> str:
    """translated_hash for a source the model translated badly. It never equals the
    source hash, so the original keeps showing; the row is retried after fresh ones."""
    return hashlib.sha256(("failed\n" + digest).encode()).hexdigest()


def translate_postings(
    session,
    client: httpx.Client,
    model: str,
    *,
    limit,
    dry_run=False,
    max_seconds: float | None = None,
    clock=time.monotonic,
):
    """Translate rows whose stored English text is missing or stale (the source changed).

    An English row gets its hash with no English text, so later runs skip it, unless
    better language detection now finds it is not English. A row with no known
    language is skipped without a hash. Rows whose translation failed validation are
    tried after all others, so they cannot use up every run. The run stops before a
    new model call once max_seconds have passed.
    """
    started = clock()
    counts = {"translated": 0, "english": 0, "unknown": 0, "failed": 0}
    session.expire_on_commit = False  # rows keep their values; no reload per row
    rows = session.scalars(
        select(Opportunity)
        .where(Opportunity.is_active)
        # Postings read from an employer's own board often carry no posted date.
        .order_by(func.coalesce(Opportunity.posted_at, Opportunity.created_at).desc())
    ).all()
    fresh, retry = [], []
    for row in rows:
        digest = source_hash(row.title, row.description)
        # A row marked English before a language was detectable is looked at again.
        if row.translated_hash == digest and (
            row.title_en
            or source_language(row.title, row.description or "") in {"English", UNKNOWN}
        ):
            continue
        (retry if row.translated_hash == failed_marker(digest) else fresh).append((row, digest))
    for row, digest in fresh + retry:
        if counts["translated"] + counts["failed"] >= limit:
            break
        text = row.description or ""
        language = source_language(row.title, text)
        if language == UNKNOWN:
            counts["unknown"] += 1
            continue
        if language == "English":
            counts["english"] += 1
            if not dry_run:
                row.title_en, row.description_en, row.translated_hash = None, None, digest
                session.commit()
            continue
        if max_seconds is not None and clock() - started >= max_seconds:
            print("Time budget spent; the rest waits for the next run.", flush=True)
            break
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
            if not isinstance(exc, httpx.HTTPError):
                # The model answered but the text is unusable: retry it after the others.
                # A network or server error says nothing about the row, so it keeps its place.
                row.translated_hash = failed_marker(digest)
                session.commit()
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
    mode.add_argument(
        "--check-model",
        action="store_true",
        help="test synthetic translation without database access",
    )
    parser.add_argument("--allow-hosted", action="store_true", help="acknowledge hosted apply")
    parser.add_argument("--ollama-url", default=os.environ.get("OLLAMA_API_URL", ""))
    parser.add_argument("--model", default=os.environ.get("TRANSLATE_MODEL", "qwen2.5:7b"))
    parser.add_argument(
        "--limit", type=int, default=DEFAULT_LIMIT, choices=range(1, 501), metavar="1-500"
    )
    parser.add_argument(
        "--max-minutes",
        type=int,
        default=DEFAULT_MAX_MINUTES,
        choices=range(1, 121),
        metavar="1-120",
        help="start no new model call after this many minutes",
    )
    args = parser.parse_args(argv)
    if not args.ollama_url and not args.dry_run:
        if args.check_model:
            print("No model URL; translation connection check failed.")
            return 1
        print("No model URL (--ollama-url or OLLAMA_API_URL); nothing translated.")
        return 0
    key = os.environ.get("OLLAMA_API_KEY", "")
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    if args.check_model:
        try:
            with httpx.Client(base_url=args.ollama_url, headers=headers, timeout=300) as client:
                translate(
                    client,
                    args.model,
                    "Praktikum Softwareentwicklung",
                    "Wir suchen einen Studenten für unser Team. Du arbeitest mit Python "
                    "und lernst von unseren Entwicklern.",
                    "German",
                )
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            print(f"Translation connection check failed ({type(exc).__name__}).")
            return 1
        print("Model connection and synthetic translation OK; no database accessed.")
        return 0
    with (
        ingestion_session(
            explicit_database_url(), dry_run=args.dry_run, allow_hosted=args.allow_hosted
        ) as session,
        httpx.Client(
            base_url=args.ollama_url or "http://127.0.0.1:11434", headers=headers, timeout=300
        ) as client,
    ):
        counts = translate_postings(
            session,
            client,
            args.model,
            limit=args.limit,
            dry_run=args.dry_run,
            max_seconds=None if args.dry_run else args.max_minutes * 60,
        )
    print(" ".join(f"{key}={value}" for key, value in counts.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())

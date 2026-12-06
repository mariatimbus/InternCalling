"""Build targeted search queries for manual European STEM discovery."""

from collections.abc import Iterable
from dataclasses import dataclass

from .sources.discovery_ats import ATS_SEARCH_HOSTS
from .sources.url_verification import CareerURLPolicy

DEFAULT_QUERY_LIMIT = 24
DOMAINS_PER_QUERY = 3


@dataclass(frozen=True)
class QueryTemplate:
    roles: tuple[str, ...]
    fields: tuple[str, ...]
    locations: tuple[str, ...]


# Each template pairs local role terminology with a STEM field and selected
# European locations. Rotating these templates keeps the search set small.
QUERY_TEMPLATES = (
    QueryTemplate(
        ("internship", "working student"),
        ("software engineering", "software development"),
        ("Ireland", "Dublin", "Netherlands", "Amsterdam"),
    ),
    QueryTemplate(
        ("Werkstudent", "Praktikum"),
        ("künstliche Intelligenz", "artificial intelligence", "Data Science"),
        ("Deutschland", "Berlin", "München"),
    ),
    QueryTemplate(
        ("stage", "alternance"),
        ("électronique", "systèmes embarqués"),
        ("France", "Paris", "Grenoble"),
    ),
    QueryTemplate(
        ("research internship", "working student"),
        ("robotics", "automation"),
        ("Switzerland", "Zurich", "Sweden", "Stockholm"),
    ),
    QueryTemplate(
        ("Praktikum", "Werkstudent"),
        ("Automobiltechnik", "Fahrzeugentwicklung", "automotive engineering"),
        ("Deutschland", "Stuttgart", "Österreich", "Graz"),
    ),
    QueryTemplate(
        ("stage", "alternance"),
        ("aéronautique", "aérospatiale", "aerospace"),
        ("France", "Toulouse", "Belgique", "Bruxelles"),
    ),
    QueryTemplate(
        ("internship", "research internship"),
        ("semiconductor", "chip design"),
        ("Netherlands", "Eindhoven", "Germany", "Dresden"),
    ),
    QueryTemplate(
        ("stage de recherche", "stage"),
        ("biotechnologie", "bio-ingénierie", "biotechnology"),
        ("France", "Lyon", "Suisse", "Lausanne"),
    ),
    QueryTemplate(
        ("Forschungspraktikum", "studentische Hilfskraft"),
        ("Ingenieurforschung", "Forschung und Entwicklung", "engineering research"),
        ("Deutschland", "Aachen", "Schweiz", "Zürich"),
    ),
)


def _alternatives(terms: Iterable[str]) -> str:
    terms = tuple(dict.fromkeys(terms))
    return f"({' OR '.join(terms)})" if len(terms) > 1 else terms[0]


def _query(template: QueryTemplate, domains: tuple[str, ...]) -> str:
    return " ".join(
        [
            _alternatives(f"site:{domain}" for domain in domains),
            *(
                _alternatives(f'"{term}"' for term in terms)
                for terms in (template.roles, template.fields, template.locations)
            ),
        ]
    )


def build_queries(
    policies: Iterable[CareerURLPolicy] = (), *, limit: int = DEFAULT_QUERY_LIMIT
) -> list[str]:
    """Return bounded, deduplicated queries using approved career and ATS hosts.

    Results depend only on the configured policies, regardless of input order.
    Search engine filtering narrows discovery. Each result still needs verification.
    """
    if type(limit) is not int or not 0 <= limit <= DEFAULT_QUERY_LIMIT:
        raise ValueError(f"query limit must be an integer between 0 and {DEFAULT_QUERY_LIMIT}")
    direct_hosts = sorted({policy.hostname for policy in policies})
    hosts = tuple(dict.fromkeys([*direct_hosts[:1], *sorted(ATS_SEARCH_HOSTS), *direct_hosts[1:]]))
    if not hosts:
        return []
    host_groups = tuple(
        hosts[index : index + DOMAINS_PER_QUERY]
        for index in range(0, len(hosts), DOMAINS_PER_QUERY)
    )
    count = min(limit, max(len(QUERY_TEMPLATES), len(host_groups)))
    # Rotate templates and domain groups independently to avoid a Cartesian product.
    queries = (
        _query(QUERY_TEMPLATES[index % len(QUERY_TEMPLATES)], host_groups[index % len(host_groups)])
        for index in range(count)
    )
    return list(dict.fromkeys(queries))

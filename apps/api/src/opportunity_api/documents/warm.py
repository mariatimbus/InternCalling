"""Deploy build step: download Tectonic and the LaTeX files both templates use.

Run from apps/api; the result in .tectonic/ ships with the function (vercel.json).
"""

import tempfile
from pathlib import Path

from . import latex


def main() -> None:
    target = latex.BUNDLED.parent
    target.mkdir(parents=True, exist_ok=True)
    tempfile.tempdir = str(target)  # latex._root() now points at the bundle
    entry = {
        "title": "Intern",
        "subtitle": "Org",
        "where": "City",
        "when": "2024",
        "bullets": ["Cut build time by 40%", "Wrote *italic* notes"],
    }
    resume = {
        "name": "Sample Student",
        "contact": ["sample@example.invalid"],
        "links": [("Site", "https://example.invalid")],
        "summary": "Sample summary.",
        "education": [{"school": "University", "when": "2024", "degree": "BSc"}],
        "experience": [entry],
        "projects": [entry],
        "activities": [entry],
        "skills": ["Python", "Excel"],
        "extras": [("Awards", ["Prize"])],
    }
    letter = {
        "name": "Sample Student",
        "contact": ["sample@example.invalid"],
        "organization": "Org",
        "title": "Intern",
        "paragraphs": ["Sample paragraph."],
    }
    for source in (latex.resume_source(resume), latex.letter_source(letter)):
        assert latex.compile_pdf(source).startswith(b"%PDF")
    print("Tectonic bundle ready:", sum(1 for _ in Path(target).rglob("*")), "files")


if __name__ == "__main__":
    main()

"""ATS check, tailored CV and cover letter (LaTeX compiled to PDF) for one job."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from ..documents import content, latex
from .cv import CurrentUser, Db
from .generated_documents import DocumentStorage, save_generated
from .opportunities import _get_opportunity_or_404, _to_matching_opportunity, _to_matching_profile

router = APIRouter(prefix="/workspace", tags=["documents"])

Keyword = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


class Keywords(BaseModel):
    model_config = ConfigDict(extra="forbid")
    keywords: list[Keyword] = Field(default_factory=list, max_length=30)


@router.post("/ats/{job_id}", response_model=content.AtsReport)
def ats_check(job_id: UUID, payload: Keywords, db: Db, user: CurrentUser) -> content.AtsReport:
    opportunity = _get_opportunity_or_404(db, job_id)
    return content.ats_report(
        content.load_candidate(db, user),
        _to_matching_profile(user, db),
        _to_matching_opportunity(opportunity),
        payload.keywords,
        opportunity.organization or "",
    )


@router.post("/documents/{job_id}/{kind}")
def tailored_pdf(
    job_id: UUID,
    kind: Literal["resume", "cover-letter"],
    payload: Keywords,
    db: Db,
    user: CurrentUser,
    storage: DocumentStorage,
) -> Response:
    opportunity = _get_opportunity_or_404(db, job_id)
    args = (
        content.load_candidate(db, user),
        _to_matching_opportunity(opportunity),
        opportunity.organization or "",
        payload.keywords,
        _to_matching_profile(user, db),
    )
    if kind == "resume":
        doc, by_model = content.resume_document(*args)
        source = latex.resume_source(doc)
    else:
        doc, by_model = content.letter_document(*args)
        source = latex.letter_source(doc)
    pdf = latex.compile_pdf(source)  # compile errors surface exactly as before; nothing is saved
    written_by = "model" if by_model else "profile"
    headers = {
        "Content-Disposition": f'attachment; filename="{kind}.pdf"',
        "Cache-Control": "private, no-store",
        "X-Written-By": written_by,
    }
    # Keep a copy for Resumes -> Tailored for jobs. Best effort: the PDF is returned either way.
    document_id = save_generated(db, storage, user, opportunity, kind, pdf, written_by)
    if document_id is not None:
        headers["X-Document-Id"] = str(document_id)
    return Response(pdf, media_type="application/pdf", headers=headers)

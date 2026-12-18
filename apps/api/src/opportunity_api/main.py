"""Application factory."""

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api import (
    account,
    applications,
    auth,
    cv,
    dev,
    documents,
    generated_documents,
    health,
    opportunities,
    profile,
    resume,
    review,
    saved_searches,
    tailoring,
    workspace,
)
from .core.config import get_settings
from .core.errors import install_exception_handlers
from .core.ratelimit import RateLimitMiddleware


def create_app() -> FastAPI:
    logging.basicConfig(level=logging.INFO)

    settings = get_settings()
    app = FastAPI(title=settings.app_name, debug=settings.debug)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.add_middleware(RateLimitMiddleware)

    install_exception_handlers(app)
    app.include_router(health.router)
    app.include_router(cv.router, prefix="/api/v1")
    app.include_router(workspace.router, prefix="/api/v1")
    app.include_router(resume.router, prefix="/api/v1")
    app.include_router(tailoring.router, prefix="/api/v1")
    app.include_router(documents.router, prefix="/api/v1")
    app.include_router(generated_documents.router, prefix="/api/v1")
    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(account.router, prefix="/api/v1")
    app.include_router(profile.router, prefix="/api/v1")
    app.include_router(profile.skills_router, prefix="/api/v1")
    app.include_router(opportunities.router, prefix="/api/v1")
    app.include_router(applications.router, prefix="/api/v1")
    app.include_router(review.router, prefix="/api/v1")
    app.include_router(saved_searches.router, prefix="/api/v1")

    if settings.debug:
        app.include_router(dev.router)

    return app


app = create_app()

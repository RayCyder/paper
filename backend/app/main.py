from __future__ import annotations

from fastapi import FastAPI

from app.api import documents, fixes, rules, sessions, system, tasks, user_marks


def create_app() -> FastAPI:
    app = FastAPI(title="paper web backend", version="0.1.0")
    app.include_router(system.router)
    app.include_router(documents.router)
    app.include_router(rules.router)
    app.include_router(sessions.router)
    app.include_router(fixes.router)
    app.include_router(user_marks.router)
    app.include_router(tasks.router)
    return app


app = create_app()

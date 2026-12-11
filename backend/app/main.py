from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from redis import RedisError
from sqlalchemy.exc import SQLAlchemyError

from app.api import auth, personal
from app.api.routes import router
from app.config import settings
from app.ops import Guard, metrics

app = FastAPI(
    title="RepoReady API",
    version="1.0",
    openapi_url="/openapi.json" if settings.app_env == "development" else None,
)
app.add_middleware(Guard)
app.get("/internal/metrics", include_in_schema=False)(metrics)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_frontend_origins,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_credentials=True,
    expose_headers=["Retry-After", "X-Cache"],
    allow_headers=["Content-Type", "X-CSRF-Token"],
)
app.include_router(router)
app.include_router(auth.router)
app.include_router(personal.router)


@app.exception_handler(RedisError)
async def store_unavailable(request: Request, exc: RedisError):
    return JSONResponse({"detail": "Session store unavailable"}, status_code=503)


@app.exception_handler(RequestValidationError)
async def invalid_input(request: Request, exc: RequestValidationError):
    # Do not echo a pasted URL containing credentials or a query token.
    return JSONResponse(
        {"detail": "Invalid repository URL, request body or identifier"}, status_code=422
    )


@app.exception_handler(SQLAlchemyError)
async def database_unavailable(request: Request, exc: SQLAlchemyError):
    return JSONResponse({"detail": "Database unavailable"}, status_code=503)

import logging
import uuid
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.config import settings
from app.routes.brief_routes import router as brief_router
from app.routes.chat_routes import router as chat_router
from app.routes.public_routes import router as public_router
from app.services.nvidia_service import AIServiceError

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("briefready.api")

try:
    from app.routes.client_reply_routes import router as client_reply_router
except ImportError:
    client_reply_router = None

app = FastAPI(title="BriefReady API (Python + NVIDIA NIM)", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CLIENT_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.middleware("http")
async def add_request_id(request: Request, call_next):
    request_id = str(uuid.uuid4())
    response = await call_next(request)
    response.headers["X-Request-Id"] = request_id
    return response


@app.exception_handler(AIServiceError)
async def ai_error_handler(_request: Request, exc: AIServiceError):
    return JSONResponse(status_code=exc.status_code, content={"error": exc.message})


@app.exception_handler(HTTPException)
async def http_error_handler(_request: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"error": str(exc.detail)})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    msg = first.get("msg", "Request validation failed.")
    return JSONResponse(status_code=400, content={"error": msg})


@app.exception_handler(Exception)
async def unhandled_error_handler(_request: Request, exc: Exception):
    logger.exception("Unhandled API error: %r", exc)
    return JSONResponse(
        status_code=500,
        content={"error": "The server couldn’t complete this request. Please try again."},
    )


@app.get("/health")
def health():
    return {"status": "ok", "service": "brief-ready-api", "stack": "python-fastapi", "provider": "nvidia"}


app.include_router(public_router)
app.include_router(brief_router)
app.include_router(chat_router)
if client_reply_router is not None:
    app.include_router(client_reply_router)
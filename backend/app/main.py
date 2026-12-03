import os
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .core.database import engine, Base
from .core.config import settings
from .api import auth, workers, sites, attendance, advances, payroll, dashboard, analytics, materials
from .models.materials import MATERIAL_TABLE_NAMES

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Ensure tables exist on startup (handles first-time Neon initialization)
    try:
        # Financial schema installation is explicit and migration-first. Preserve startup handling
        # for existing tables, but never silently install Materials during an application deploy.
        Base.metadata.create_all(bind=engine, tables=[t for t in Base.metadata.sorted_tables
                                                     if t.name not in MATERIAL_TABLE_NAMES])
    except Exception as e:
        print(f"Database initialization warning: {e}")
    yield

# Interactive API docs and the OpenAPI schema are for local development only; hosted (production and
# preview) deployments do not expose them.
_docs_enabled = not settings.is_production

app = FastAPI(
    title="Attendly API",
    description="Dedicated single-admin API for Attendly workforce attendance, advances, and payroll management.",
    version="1.0.0",
    docs_url="/docs" if _docs_enabled else None,
    redoc_url="/redoc" if _docs_enabled else None,
    openapi_url="/openapi.json" if _docs_enabled else None,
    lifespan=lifespan
)

# Parse allowed origins for CORS (safe for allow_credentials=True). Local dev-server origins are only
# allowed outside hosted deployments; production serves the app and the API from the same origin.
LOCAL_DEV_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]
default_origins = [] if settings.is_production else list(LOCAL_DEV_ORIGINS)

frontend_env = os.getenv("FRONTEND_URL") or settings.FRONTEND_URL
if frontend_env:
    for url in frontend_env.split(","):
        cleaned = url.strip().rstrip("/")
        if cleaned and cleaned not in default_origins:
            default_origins.append(cleaned)

app.add_middleware(
    CORSMiddleware,
    allow_origins=default_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API Routers
app.include_router(auth.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")
app.include_router(workers.router, prefix="/api")
app.include_router(sites.router, prefix="/api")
app.include_router(attendance.router, prefix="/api")
app.include_router(advances.router, prefix="/api")
app.include_router(payroll.router, prefix="/api")
app.include_router(analytics.router, prefix="/api")
app.include_router(materials.router, prefix="/api")

@app.get("/")
def root():
    return {
        "status": "online",
        "service": "Attendly API",
        "version": "1.0.0",
        "docs": "/docs" if _docs_enabled else None
    }

@app.get("/health", tags=["System"])
@app.get("/api/health", tags=["System"])
def health_check():
    return {
        "status": "healthy"
    }

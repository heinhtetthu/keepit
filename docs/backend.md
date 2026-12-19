# Backend

## Stack

- Python 3.12+
- FastAPI
- SQLAlchemy 2.x (async)
- Alembic
- Pydantic v2
- PostgreSQL

## Structure

```
apps/api/
├── app/
│   ├── api/v1/        # Route handlers
│   ├── core/          # Config, security, exceptions
│   ├── db/            # Sessions, workspace mixin, row-level security
│   ├── models/        # SQLAlchemy models
│   ├── schemas/       # Pydantic schemas
│   ├── services/      # Business logic (Excel/PDF/CSV in export.py, report_jobs.py)
│   ├── tools/         # Admin commands (platform admin, password reset, showcase)
│   ├── workers/       # Background scheduler
│   └── main.py        # FastAPI app
├── alembic/           # Migrations
├── tests/             # Test suite
└── requirements.txt
```

## Running Locally

```bash
cd apps/api
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

## Migrations

```bash
alembic upgrade head
alembic revision --autogenerate -m "description"
```

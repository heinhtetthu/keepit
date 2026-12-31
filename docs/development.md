# Development

## Prerequisites

- Python 3.12+
- Node.js 20+
- Docker

## Backend Setup

```bash
cd apps/api
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

## Frontend Setup

```bash
cd apps/web
npm install
npm run dev
```

## Running Tests

```bash
# Backend
cd apps/api
pytest

# Frontend
cd apps/web
npm run lint
```

## Demo data

`python -m app.sample_data` (in the backend container: `docker compose exec -w /app backend python -m app.sample_data --reset`) fills the demo workspace through the real API, so validation, history and the audit trail are the same as in the app:

* **People:** 260 employees, all with Myanmar names, departments, titles that fit the department, business units, regions in layers (Myanmar > Yangon, Thailand > Bangkok), phones, avatars, join dates, and about 15% who have resigned.
* **Shared accounts:** six (HR, Finance, Sales, Events, Hello, Reception): three with a licence, one that still needs one, two that work without.
* **Assets:** about 430 across 15 asset types. Brand, model and specs come from the maker's real configurations (a Latitude 5440 has an i5-1345U or i7-1365U, Iris Xe and Windows 11 Pro; an iPhone 15 has an A16 Bionic and iOS); serials follow each maker's format (Dell service tags, HP and Lenovo prefixes, Luhn-valid IMEIs for phones); prices are realistic, in USD for hardware and MMK for accessories. Earlier holders end on their resignation date, repairs go to the maker's service centre or a shop that fixes that kind of device, and laptops on loan cover open repairs.
* **Lists:** every asset type has a spec template and a useful life; every spec field has values; vendors have roles and contacts; locations have rooms, cabinets and drawers inside them. Every written-off asset has a reason and a date.
* **Records** for the record types already in the workspace: subscriptions with real list prices per seat, company domains with registrar prices, a Microsoft 365 licence per employee (with seat moves after resignations), vehicles with Myanmar plates, and a BitLocker record for each Windows laptop still in service, naming who holds it. About a third were renewed in the last term, with payment details.
* **Also:** exchange-rate history, report jobs, custom roles, reminder messages, saved views for the owner, a few items in the trash, and AssetWise/Renewly import ids on older rows.
* **Teamwork** (`app/sample_teamwork.py`): seven colleagues with different access, four teams, comments with mentions, tasks in every state, documents as small PDFs linked to assets, employees and records, and a batch of licences (only where the licence type allows bulk add). The colleagues cannot sign in and no email is sent. The workspace's own administrators are mentioned and given tasks; nothing is written in their name.

`--add` adds only the teamwork part to a workspace that is already filled. It removes and changes nothing, and stops if the sample teams are there already.

`--reset` clears the demo workspace's sample data first (employees, assets, records, lists, saved views, exchange rates and custom roles); users, record types, reminder rules, bots, settings and the audit trail stay. Of the documents, only those uploaded by the sample colleagues are removed. It runs the same way on a production server (it addresses the API by the first name in `ALLOWED_HOSTS`), and a workspace with no default currency is set to MMK, the demo company's currency. The showcase workspace (`python -m app.tools.showcase`) uses the same generator with people and offices from many countries and USD.

## Database Migrations

```bash
cd apps/api
alembic revision --autogenerate -m "description"
alembic upgrade head
```

## Code Style

- Backend: PEP 8, type hints
- Frontend: ESLint, Prettier

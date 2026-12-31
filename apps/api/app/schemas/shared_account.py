from datetime import date, datetime

from pydantic import BaseModel, Field, field_validator


def _email(v: str | None) -> str | None:
    # Loose, like employees: internal domains such as .local are legitimate.
    v = (v or "").strip()
    if not v or "@" not in v.strip("@") or any(c.isspace() for c in v):
        raise ValueError("Enter the account's email address")
    return v


def _name(v: str | None) -> str | None:
    v = (v or "").strip()
    if not v or v.lower() == "unassigned":
        raise ValueError("Enter a name for the account")
    return v


class SharedAccountIn(BaseModel):
    name: str = Field(max_length=200)
    email: str = Field(max_length=255)
    business_unit: str | None = Field(default=None, max_length=100)
    responsible_ids: list[int] = Field(default=[], max_length=50, description="The employees who look after this account")
    needs_license: bool = Field(default=False, description="This account must hold a license of its own")
    notes: str | None = Field(default=None, max_length=2000)

    _check_name = field_validator("name")(_name)
    _check_email = field_validator("email")(_email)


class SharedAccountUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    email: str | None = Field(default=None, max_length=255)
    business_unit: str | None = Field(default=None, max_length=100)
    responsible_ids: list[int] | None = Field(default=None, max_length=50, description="Replaces the whole list")
    needs_license: bool | None = None
    notes: str | None = Field(default=None, max_length=2000)

    _check_name = field_validator("name")(_name)
    _check_email = field_validator("email")(_email)


class ResponsibleOut(BaseModel):
    id: int
    name: str
    active: bool = Field(description="False: this person has left")


class SharedAccountOut(BaseModel):
    id: int
    name: str
    email: str
    business_unit: str | None
    responsible: list[ResponsibleOut] = Field(description="The employees who look after it")
    needs_license: bool
    notes: str | None
    licenses: int | None = Field(description="Licenses it holds now, in the record types you can see")
    created_at: datetime


class SeatOut(BaseModel):
    record_id: int
    name: str
    record_type_id: int
    record_type_name: str
    record_type_slug: str
    product: str | None
    since: date | None


class SharedAccountDetail(BaseModel):
    account: SharedAccountOut
    seats: list[SeatOut]


class TypedHolder(BaseModel):
    """A license holder that was typed in and is neither an employee nor a shared account."""
    holder: str
    email: str | None
    licenses: int
    account_id: int | None = Field(description="A shared account with this address already exists")
    account_name: str | None


class ConvertItem(BaseModel):
    holder: str = Field(min_length=1, max_length=500, description="The holder as typed")
    holder_email: str | None = Field(default=None, max_length=500, description="The Email on those licenses, as listed")
    account_id: int | None = Field(default=None, description="Link to this account instead of making a new one")
    account: SharedAccountIn | None = None


class ConvertRequest(BaseModel):
    items: list[ConvertItem] = Field(min_length=1, max_length=200)


class ConvertResult(BaseModel):
    created: int
    linked: int = Field(description="Licenses that now belong to a shared account")


class HandOverRequest(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=1000)
    responsible_ids: list[int] = Field(min_length=1, max_length=50)
    replace: bool = Field(default=True, description="False: add them to the people already responsible")

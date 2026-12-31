import re
from datetime import datetime
from pydantic import BaseModel, EmailStr, Field, field_validator

USERNAME_RE = re.compile(r"^[a-z0-9._-]+$")


def _check_username(v: str) -> str:
    if not USERNAME_RE.fullmatch(v):
        raise ValueError("Use lowercase letters, numbers, dots, dashes or underscores only")
    return v


class UserCreate(BaseModel):
    email: EmailStr
    name: str = Field(min_length=1, max_length=255)
    username: str = Field(min_length=1, max_length=255)
    # No password: everyone added is invited by email and chooses their own (or, if they
    # already use Keepit elsewhere, accepts with the password they have).
    role_id: int | None = None
    is_active: bool = True

    @field_validator("username")
    @classmethod
    def clean_username(cls, v: str) -> str:
        return _check_username(v.strip().lower())


class UserUpdate(BaseModel):
    email: EmailStr | None = None
    name: str | None = Field(default=None, min_length=1, max_length=255)
    username: str | None = Field(default=None, min_length=1, max_length=255)
    role_id: int | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8, max_length=255)

    @field_validator("username")
    @classmethod
    def clean_username(cls, v: str | None) -> str | None:
        if v is None:
            return v
        return _check_username(v.strip().lower())


class PasswordChangeRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=255)


class ProfileUpdateRequest(BaseModel):
    """Fields a user may edit for their own account from Settings."""
    username: str | None = Field(default=None, min_length=1, max_length=255)
    name: str | None = Field(default=None, min_length=1, max_length=255)

    @field_validator("username")
    @classmethod
    def clean_username(cls, v: str | None) -> str | None:
        if v is None:
            return v
        return _check_username(v.strip().lower())


class RecordTypeAccessRequest(BaseModel):
    record_type_ids: list[int] = []


class UserResponse(BaseModel):
    id: int
    email: EmailStr
    name: str
    username: str | None = None
    has_avatar: bool = False
    mfa_enabled: bool = False
    is_active: bool
    is_superuser: bool
    is_owner: bool = False
    invitation_pending: bool = False
    last_login: datetime | None
    roles: list["RoleResponse"]
    permissions: list[str]
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class RoleResponse(BaseModel):
    id: int
    name: str
    description: str | None
    is_system: bool
    scope: str | None = None
    level: int | None = None
    permissions: list["PermissionResponse"] = []

    model_config = {"from_attributes": True}


class RoleCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str | None = None
    permission_ids: list[int] = []


class RoleUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    permission_ids: list[int] | None = None


class PermissionResponse(BaseModel):
    id: int
    name: str
    description: str | None

    model_config = {"from_attributes": True}


class CurrentUser(BaseModel):
    id: int
    email: EmailStr
    name: str
    username: str | None = None
    has_avatar: bool = False
    is_superuser: bool
    permissions: list[str]
    roles: list[str]
    must_change_password: bool = False
    # Created the workspace (a system administrator others cannot remove).
    is_owner: bool = False
    # light | dark | system: the person's own, in every workspace.
    theme: str = "light"
    # en | my: the person's own, in every workspace.
    language: str = "en"
    # Keepit staff: may open the platform console (only from the staff workspace).
    is_platform_admin: bool = False
    # Keepit's owner: adds and removes platform admins.
    is_platform_owner: bool = False
    # Set while Keepit staff work inside a customer's workspace: {staff_name, reason, expires_at, workspace_name}.
    support: dict | None = None
    # {record_type_id: 'view' | 'edit'}; None = every type with edit (system administrators).
    record_type_access: dict[int, str] | None = None

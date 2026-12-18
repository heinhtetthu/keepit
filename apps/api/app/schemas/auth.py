from pydantic import BaseModel, EmailStr, Field


class LoginRequest(BaseModel):
    """Users sign in with their email address. Usernames are unique only within a
    workspace, so they cannot identify an account at sign-in."""
    identifier: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=1, max_length=1024)
    otp: str | None = Field(default=None, max_length=128)
    # Sign straight into this workspace when the email belongs to several.
    workspace_id: int | None = None


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str | None = None
    token_type: str = "bearer"


class RefreshRequest(BaseModel):
    refresh_token: str | None = None


class PasswordResetRequest(BaseModel):
    email: EmailStr


class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str

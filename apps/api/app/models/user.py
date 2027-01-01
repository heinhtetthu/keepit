from datetime import datetime

from sqlalchemy import Index, Boolean, DateTime, ForeignKey, Integer, String, Table, Column, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.db.tenant import OptionalWorkspaceMixin, WorkspaceMixin
from app.db.legacy import LegacyMixin, legacy_unique

user_roles = Table(
    "user_roles",
    Base.metadata,
    Column("user_id", ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("role_id", ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True),
)

role_permissions = Table(
    "role_permissions",
    Base.metadata,
    Column("role_id", ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True),
    Column("permission_id", ForeignKey("permissions.id", ondelete="CASCADE"), primary_key=True),
)


class Permission(Base, TimestampMixin):
    __tablename__ = "permissions"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text)

    roles: Mapped[list["Role"]] = relationship(secondary=role_permissions, back_populates="permissions")


class Role(OptionalWorkspaceMixin, Base, TimestampMixin):
    """System roles are shared by every workspace (workspace_id NULL, read-only
    there); custom roles belong to one workspace."""
    __tablename__ = "roles"
    __table_args__ = (UniqueConstraint("workspace_id", "name", name="uq_roles_name", postgresql_nulls_not_distinct=True),)

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text)
    is_system: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Structured access: scope = assets | records | workspace | assistant; NULL = custom role.
    scope: Mapped[str | None] = mapped_column(String(20))
    level: Mapped[int | None] = mapped_column(Integer)

    permissions: Mapped[list[Permission]] = relationship(secondary=role_permissions, back_populates="roles")
    users: Mapped[list["User"]] = relationship(secondary=user_roles, back_populates="roles")


class User(WorkspaceMixin, Base, TimestampMixin, LegacyMixin):
    __tablename__ = "users"
    # Email identifies the account everywhere (sign-in); a username only within its workspace.
    # One person may have a row in several workspaces (app/services/identity.py):
    # emails and usernames are unique within a workspace.
    __table_args__ = (legacy_unique("users"), UniqueConstraint("workspace_id", "username", name="uq_users_username"),
                      UniqueConstraint("workspace_id", "email", name="uq_users_email"),
                      Index("ix_users_lower_email", text("lower(email)")))

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    username: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_superuser: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Keepit staff. Created only from the server command line (app.tools.create_platform_admin).
    is_platform_admin: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    # The person who created the workspace (one per workspace): a system administrator
    # that other admins cannot remove, demote, deactivate or edit. Ownership can be handed over.
    is_owner: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    # Keepit's owner: the platform admin who runs the whole system and adds or removes other platform admins.
    is_platform_owner: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    # Light/dark: the person's own choice, the same in every workspace they belong to.
    theme: Mapped[str] = mapped_column(String(10), default="light", server_default="light", nullable=False)
    # The language of the emails they get (en, my), also the same in every workspace.
    # Screens are not here: that choice stays in the browser, per person and device.
    language: Mapped[str] = mapped_column(String(10), default="en", server_default="en", nullable=False)
    # Invited by email and has not chosen a password yet (cannot sign in until then).
    invitation_pending: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    # A "Keepit support" row: the staff member (platform admin) it stands in for.
    # It has no usable password; sessions come only from the platform console.
    support_for_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    last_login: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    session_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    mfa_secret: Mapped[str | None] = mapped_column(Text)
    mfa_pending_secret: Mapped[str | None] = mapped_column(Text)
    mfa_pending_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    mfa_last_step: Mapped[int | None] = mapped_column(Integer)
    mfa_recovery_hashes: Mapped[str | None] = mapped_column(Text)
    # Profile photo, stored inline as base64 for simplicity (small images only).
    avatar_base64: Mapped[str | None] = mapped_column(Text)
    avatar_mime: Mapped[str | None] = mapped_column(String(100))
    # Forces a password change on next login (seeded admin, admin resets).
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)

    @property
    def has_avatar(self) -> bool:
        return bool(self.avatar_base64 and self.avatar_mime)

    @property
    def mfa_enabled(self) -> bool:
        return bool(self.mfa_secret)

    roles: Mapped[list[Role]] = relationship(secondary=user_roles, back_populates="users")

    @property
    def permissions(self) -> set[str]:
        perms: set[str] = set()
        for role in self.roles:
            for perm in role.permissions:
                perms.add(perm.name)
        return perms


class UserRecordTypeAccess(WorkspaceMixin, Base, TimestampMixin):
    """Explicit per-user grant: user may access listed record types.

    A user with no rows sees no record types unless they are a superuser.
    """
    __tablename__ = "user_record_type_access"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    record_type_id: Mapped[int] = mapped_column(ForeignKey("record_types.id", ondelete="CASCADE"), nullable=False, index=True)
    # View-only grants still show the type; writes need can_edit (and the role's record.* permission).
    can_edit: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true", nullable=False)

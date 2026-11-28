from sqlalchemy.dialects.postgresql import UUID

from extensions import db


INVITATION_PENDING = "pending"
INVITATION_ACCEPTED = "accepted"
INVITATION_REVOKED = "revoked"
INVITATION_EXPIRED = "expired"

INVITATION_STATUSES = (
    INVITATION_PENDING,
    INVITATION_ACCEPTED,
    INVITATION_REVOKED,
    INVITATION_EXPIRED,
)


class BusinessInvitation(db.Model):
    """
    An invitation for someone to join a business as an employee.

    Lifecycle:

        pending -> accepted
        pending -> revoked
        pending -> expired

    Only a SHA-256 hash of the invitation token is stored (token_hash).
    The token itself exists only in the invitation link and is never
    returned by the API after the invitation has been created.

    Created by backend/migrations/sql/0003_business_foundation.sql
    """

    __tablename__ = "business_invitations"

    id = db.Column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=db.text("gen_random_uuid()")
    )

    business_id = db.Column(
        UUID(as_uuid=True),
        db.ForeignKey("businesses.id", ondelete="CASCADE"),
        nullable=False,
        index=True
    )

    # Always stored lowercase.
    email = db.Column(
        db.Text,
        nullable=False
    )

    role = db.Column(
        db.Text,
        nullable=False
    )

    # Null only on invitations that pre-date Phase 2.
    token_hash = db.Column(
        db.Text,
        unique=True
    )

    status = db.Column(
        db.Text,
        nullable=False,
        default=INVITATION_PENDING,
        server_default=INVITATION_PENDING
    )

    # The Supabase auth.users foreign keys are enforced by PostgreSQL.
    # They are intentionally not declared here (other schema).
    invited_by = db.Column(UUID(as_uuid=True))

    expires_at = db.Column(db.DateTime(timezone=True))

    accepted_by = db.Column(UUID(as_uuid=True))
    accepted_at = db.Column(db.DateTime(timezone=True))

    revoked_by = db.Column(UUID(as_uuid=True))
    revoked_at = db.Column(db.DateTime(timezone=True))

    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        server_default=db.func.now()
    )

    updated_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        server_default=db.func.now(),
        onupdate=db.func.now()
    )

    branches = db.relationship(
        "BusinessInvitationBranch",
        backref="invitation",
        cascade="all, delete-orphan",
        lazy="selectin"
    )

    __table_args__ = (
        db.CheckConstraint(
            "status IN ('pending', 'accepted', 'revoked', 'expired')",
            name="business_invitations_status_check"
        ),
        db.CheckConstraint(
            "email = lower(email)",
            name="business_invitations_email_lowercase_check"
        ),
    )

    def to_dict(self):
        """
        Safe representation. Never includes the token or its hash.
        """

        return {
            "id": str(self.id),
            "business_id": str(self.business_id),
            "email": self.email,
            "role": self.role,
            "status": self.status,
            "branch_ids": [
                str(item.branch_id)
                for item in self.branches
            ],
            "invited_by": (
                str(self.invited_by)
                if self.invited_by else None
            ),
            "expires_at": (
                self.expires_at.isoformat()
                if self.expires_at else None
            ),
            "accepted_at": (
                self.accepted_at.isoformat()
                if self.accepted_at else None
            ),
            "revoked_at": (
                self.revoked_at.isoformat()
                if self.revoked_at else None
            ),
            "created_at": (
                self.created_at.isoformat()
                if self.created_at else None
            )
        }

    def __repr__(self):
        return (
            f"<BusinessInvitation {self.id} "
            f"business={self.business_id} status={self.status}>"
        )


class BusinessInvitationBranch(db.Model):
    """A branch an invited employee will be assigned to on acceptance."""

    __tablename__ = "business_invitation_branches"

    invitation_id = db.Column(
        UUID(as_uuid=True),
        db.ForeignKey(
            "business_invitations.id",
            ondelete="CASCADE"
        ),
        primary_key=True,
        nullable=False
    )

    branch_id = db.Column(
        UUID(as_uuid=True),
        db.ForeignKey(
            "branches.id",
            ondelete="CASCADE"
        ),
        primary_key=True,
        nullable=False,
        index=True
    )

    def __repr__(self):
        return (
            f"<BusinessInvitationBranch invitation={self.invitation_id} "
            f"branch={self.branch_id}>"
        )

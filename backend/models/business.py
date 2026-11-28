from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import deferred

from extensions import db


# Phase 2 profile and location columns. See Business below.
PROFILE_EXTRA_GROUP = "profile_extra"

PROFILE_EXTRA_FIELDS = (
    "description",
    "website",
    "city",
    "region",
    "country",
    "latitude",
    "longitude",
)


class Business(db.Model):
    """A business tenant on MyDuka."""

    __tablename__ = "businesses"

    id = db.Column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=db.text("gen_random_uuid()")
    )

    name = db.Column(
        db.Text,
        nullable=False
    )

    slug = db.Column(
        db.Text,
        nullable=False,
        unique=True,
        index=True
    )

    phone = db.Column(db.Text)
    email = db.Column(db.Text)
    address = db.Column(db.Text)
    logo_url = db.Column(db.Text)

    # Phase 2 profile and location columns.
    #
    # They are deferred so that Phase 1 queries (sign-in, business
    # registration, membership checks) never select them. Those flows
    # therefore keep working even if the Phase 2 migration has not been
    # applied yet. Code that needs them loads the whole group with
    # undefer_group(PROFILE_EXTRA_GROUP).
    description = deferred(
        db.Column(db.Text),
        group=PROFILE_EXTRA_GROUP
    )
    website = deferred(
        db.Column(db.Text),
        group=PROFILE_EXTRA_GROUP
    )
    city = deferred(
        db.Column(db.Text),
        group=PROFILE_EXTRA_GROUP
    )
    region = deferred(
        db.Column(db.Text),
        group=PROFILE_EXTRA_GROUP
    )
    country = deferred(
        db.Column(db.Text),
        group=PROFILE_EXTRA_GROUP
    )
    latitude = deferred(
        db.Column(db.Numeric(9, 6)),
        group=PROFILE_EXTRA_GROUP
    )
    longitude = deferred(
        db.Column(db.Numeric(9, 6)),
        group=PROFILE_EXTRA_GROUP
    )

    is_active = db.Column(
        db.Boolean,
        nullable=False,
        server_default=db.true()
    )

    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        server_default=db.func.now()
    )

    updated_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        server_default=db.func.now()
    )

    def to_dict(self):
        return {
            "id": str(self.id),
            "name": self.name,
            "slug": self.slug,
            "phone": self.phone,
            "email": self.email,
            "address": self.address,
            "logo_url": self.logo_url,
            "is_active": self.is_active,
            "created_at": (
                self.created_at.isoformat()
                if self.created_at else None
            )
        }

    def to_profile_dict(self):
        """
        Full business profile, including the Phase 2 columns.

        Load the instance with undefer_group(PROFILE_EXTRA_GROUP)
        first, otherwise each deferred column costs its own query.
        """

        profile = self.to_dict()

        profile["updated_at"] = (
            self.updated_at.isoformat()
            if self.updated_at else None
        )

        for field in PROFILE_EXTRA_FIELDS:
            value = getattr(self, field)

            if field in ("latitude", "longitude"):
                value = float(value) if value is not None else None

            profile[field] = value

        return profile

    def __repr__(self):
        return f"<Business {self.slug}>"

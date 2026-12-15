"""Amazon Cognito JWT verification, open-source registration whitelist, and Lambda triggers."""
from .jwt_verify import (
    AuthError,
    bearer_token_from_event,
    extract_verified_user,
    is_teacher,
    parse_cognito_groups,
    verify_cognito_jwt,
)
from .whitelist import (
    CONFIG_SCOPE_KEY,
    EMAIL_PREFIX,
    VALID_MODES,
    VALID_ROLES,
    evaluate_registration,
    load_whitelist_config,
    normalize_domain,
    normalize_email,
    parse_csv_domains,
    parse_csv_emails,
)

__all__ = [
    "AuthError",
    "CONFIG_SCOPE_KEY",
    "EMAIL_PREFIX",
    "VALID_MODES",
    "VALID_ROLES",
    "bearer_token_from_event",
    "evaluate_registration",
    "extract_verified_user",
    "is_teacher",
    "load_whitelist_config",
    "normalize_domain",
    "normalize_email",
    "parse_cognito_groups",
    "parse_csv_domains",
    "parse_csv_emails",
    "verify_cognito_jwt",
]

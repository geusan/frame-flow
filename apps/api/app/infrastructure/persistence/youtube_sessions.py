"""One encrypted grant per channel, scoped to an opaque browser cookie."""
import secrets
from datetime import timedelta
from hashlib import sha256

from sqlalchemy import delete, select, update

from ...database import SessionLocal, YouTubeSessionRecord as Session
from ...domain import utc_now

SESSION_LIFETIME = timedelta(days=30)


def _key(session_id: str) -> str:
    return sha256(session_id.encode()).hexdigest()


def _in_browser(session_id: str):
    return (Session.browser_id == _key(session_id)) & (Session.created_at >= utc_now() - SESSION_LIFETIME)


def purge_expired() -> None:
    with SessionLocal() as db:
        db.execute(delete(Session).where(Session.created_at < utc_now() - SESSION_LIFETIME))
        db.commit()


def connect(session_id: str, credentials: str, replace_id: str | None) -> str:
    # Rotate the browser secret on each successful OAuth grant. Other channels
    # retain their own creation time and encrypted tokens.
    new_session = secrets.token_urlsafe(32)
    key = _key(new_session)
    with SessionLocal() as db:
        if session_id:
            if replace_id:
                db.execute(delete(Session).where(_in_browser(session_id), Session.id == replace_id))
            db.execute(update(Session).where(_in_browser(session_id)).values(browser_id=key))
        db.add(Session(id=key, browser_id=key, encrypted_credentials=credentials))
        db.commit()
    return new_session


def connections(session_id: str) -> list[tuple[str, str]]:
    if not session_id:
        return []
    with SessionLocal() as db:
        rows = db.execute(select(Session.id, Session.encrypted_credentials).where(_in_browser(session_id))
                          .order_by(Session.selected_at.desc(), Session.created_at.desc(), Session.id))
        return [(row.id, row.encrypted_credentials) for row in rows]


def activate(session_id: str, connection_id: str) -> bool:
    with SessionLocal() as db:
        result = db.execute(update(Session).where(_in_browser(session_id), Session.id == connection_id)
                            .values(selected_at=utc_now()))
        db.commit()
        return bool(result.rowcount)


def refresh(session_id: str, connection_id: str, previous: str, credentials: str) -> None:
    with SessionLocal() as db:
        db.execute(update(Session).where(_in_browser(session_id), Session.id == connection_id,
                                         Session.encrypted_credentials == previous)
                   .values(encrypted_credentials=credentials))
        db.commit()


def remove(session_id: str, connection_id: str, *, previous: str | None = None) -> bool:
    statement = delete(Session).where(_in_browser(session_id), Session.id == connection_id)
    if previous is not None:
        statement = statement.where(Session.encrypted_credentials == previous)
    with SessionLocal() as db:
        result = db.execute(statement)
        db.commit()
        return bool(result.rowcount)

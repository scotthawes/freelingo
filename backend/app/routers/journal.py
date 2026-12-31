"""Weekly unaided writing journal (tutor-corrected, saved timeline)."""

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_active_study_plan, get_current_user
from app.core.limiter import limiter
from app.models.journal import JournalEntry
from app.models.study_plan import StudyPlan
from app.models.user import User
from app.services.lesson_generator import evaluate_free_write
from app.services.llm_adapter import LLMError

router = APIRouter(prefix="/api/journal", tags=["journal"])


class JournalCreate(BaseModel):
    text: str = Field(min_length=10, max_length=5000)
    title: str = Field(default="", max_length=200)


def _entry_out(entry: JournalEntry) -> dict:
    return {
        "id": entry.id,
        "title": entry.title,
        "text": entry.text,
        "score": entry.score,
        "feedback": entry.feedback,
        "corrections": entry.corrections or [],
        "created_at": entry.created_at.isoformat() if entry.created_at else None,
    }


@router.get("")
@limiter.limit("60/minute")
async def list_journal_entries(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[dict]:
    result = await db.execute(
        select(JournalEntry)
        .where(JournalEntry.user_id == current_user.id)
        .order_by(JournalEntry.created_at.desc(), JournalEntry.id.desc())
        .limit(limit)
    )
    return [_entry_out(entry) for entry in result.scalars().all()]


@router.post("", status_code=status.HTTP_201_CREATED)
@limiter.limit("10/minute")
async def create_journal_entry(
    request: Request,
    body: JournalCreate,
    current_user: User = Depends(get_current_user),
    plan: StudyPlan = Depends(get_active_study_plan),
    db: AsyncSession = Depends(get_db),
) -> dict:
    try:
        result = await evaluate_free_write(
            cefr_level=plan.cefr_level,
            prompt=body.title or "Journal entry",
            criteria=["grammar", "spelling", "coherence"],
            answer=body.text,
            target_language=plan.target_language,
            native_language=current_user.native_language or "en",
        )
    except LLMError:
        raise HTTPException(
            status_code=503, detail="The tutor is unavailable right now"
        ) from None
    corrections = [
        item.model_dump() if hasattr(item, "model_dump") else item
        for item in (result.corrections or [])
    ]
    entry = JournalEntry(
        user_id=current_user.id,
        study_plan_id=plan.id,
        title=body.title.strip(),
        text=body.text.strip(),
        score=result.score,
        feedback=result.feedback,
        corrections=corrections or None,
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    return _entry_out(entry)

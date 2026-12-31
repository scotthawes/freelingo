import asyncio
import random
import copy
import json
import re
import unicodedata
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Request, status
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.analytics import enqueue_analytics
from app.core.database import get_db
from app.core.deps import (
    check_subscription_or_freemium_access,
    get_active_study_plan,
    get_current_user,
    get_redis,
)
from app.core.limiter import limiter
from app.models.conjugation_attempt import ConjugationAttempt
from app.models.flashcard import Flashcard
from app.models.lesson import Exercise, Lesson
from app.models.study_plan import StudyPlan
from app.models.user import User
from app.schemas.lessons import (
    ExerciseAnswerRequest,
    ExerciseAnswerResponse,
    ExerciseResponse,
    FeedbackAnswerParts,
    FreeWriteCorrection,
    LessonDetailResponse,
    LessonResponse,
    NativeExerciseExplanationResponse,
    NativeExerciseHintResponse,
    NativeExplanationResponse,
    NativeQuestionTranslation,
    QuestionTranslationResponse,
)
from app.services.language_helpers import get_language_name, get_native_language_name
from app.services.learning_analytics import LearningEvent, record_learning_event
from app.services.lesson_generator import (
    evaluate_fill_blank,
    evaluate_free_write,
    evaluate_pronunciation,
    hint_reveals_answer,
    regenerate_exercise,
)
from app.services.llm_adapter import (
    LLMError,
    LLMTimeoutError,
    LLMUnavailableError,
    llm_adapter,
)
from app.services.progress_rewards import reward_plan_completion
from app.services.progress_service import update_daily_progress, upsert_unit_competency
from app.utils.lesson_exercises import (
    cached_question_translation,
    exercise_listening_ready,
    exercise_listening_text,
    normalized_exercise_text,
    stamp_question_translation,
    valid_question_translation,
)

router = APIRouter(prefix="/api/lessons", tags=["lessons"])

QUESTION_TRANSLATION_TIMEOUT_SECONDS = 20.0
LESSON_HELP_TIMEOUT_SECONDS = 20.0


_ANSWER_FEEDBACK: dict[str, dict[str, str]] = {
    "cs": {
        "correct": "Správně!",
        "correct_answer": "Správná odpověď: {answer}",
        "free_write_unavailable": "Odpověď na otevřenou otázku teď nelze vyhodnotit.",
        "good_pronunciation": "Výborná výslovnost!",
        "target_phrase": "Text k přečtení: {answer}",
    },
    "ko": {
        "correct": "정답입니다!",
        "correct_answer": "정답: {answer}",
        "free_write_unavailable": "지금은 서술형 답안을 채점할 수 없습니다.",
        "good_pronunciation": "발음이 좋아요!",
        "target_phrase": "소리 내어 읽을 문장: {answer}",
    },
    "ja": {
        "correct": "正解です！",
        "correct_answer": "正解は「{answer}」です。",
        "free_write_unavailable": "現在、自由記述の回答を採点できません。",
        "good_pronunciation": "いい発音です！",
        "target_phrase": "読み上げるフレーズは「{answer}」です。",
    },
    "zh-Hans": {
        "correct": "答对了！",
        "correct_answer": "正确答案是：{answer}",
        "free_write_unavailable": "暂时无法评估你的写作答案。",
        "good_pronunciation": "发音不错！",
        "target_phrase": "要朗读的是：{answer}",
    },
    "zh-Hant": {
        "correct": "答對了！",
        "correct_answer": "正確答案是：{answer}",
        "free_write_unavailable": "目前無法評閱你的寫作答案。",
        "good_pronunciation": "發音不錯！",
        "target_phrase": "這題要朗讀的是：{answer}",
    },
    "en": {
        "correct": "Correct!",
        "correct_answer": "The correct answer is: {answer}",
        "free_write_unavailable": "Could not evaluate free-write answer at this time.",
        "good_pronunciation": "Good pronunciation!",
        "target_phrase": "The target phrase was: {answer}",
    },
    "es": {
        "correct": "Correcto!",
        "correct_answer": "La respuesta correcta es: {answer}",
        "free_write_unavailable": "No se pudo evaluar la respuesta escrita en este momento.",
        "good_pronunciation": "Buena pronunciacion!",
        "target_phrase": "La frase objetivo era: {answer}",
    },
    "de": {
        "correct": "Richtig!",
        "correct_answer": "Die richtige Antwort ist: {answer}",
        "free_write_unavailable": "Die schriftliche Antwort konnte momentan nicht bewertet werden.",
        "good_pronunciation": "Gute Aussprache!",
        "target_phrase": "Der Zielsatz war: {answer}",
    },
    "fr": {
        "correct": "Correct !",
        "correct_answer": "La bonne reponse est : {answer}",
        "free_write_unavailable": "Impossible d'evaluer la reponse ecrite pour le moment.",
        "good_pronunciation": "Bonne prononciation !",
        "target_phrase": "La phrase cible etait : {answer}",
    },
    "it": {
        "correct": "Corretto!",
        "correct_answer": "La risposta corretta e: {answer}",
        "free_write_unavailable": "Non e possibile valutare la risposta scritta in questo momento.",
        "good_pronunciation": "Buona pronuncia!",
        "target_phrase": "La frase obiettivo era: {answer}",
    },
    "pt": {
        "correct": "Correto!",
        "correct_answer": "A resposta correta e: {answer}",
        "free_write_unavailable": "Nao foi possivel avaliar a resposta escrita neste momento.",
        "good_pronunciation": "Boa pronuncia!",
        "target_phrase": "A frase-alvo era: {answer}",
    },
    "ru": {
        "correct": "Правильно!",
        "correct_answer": "Правильный ответ: {answer}",
        "free_write_unavailable": "Сейчас не удалось оценить письменный ответ.",
        "good_pronunciation": "Хорошее произношение!",
        "target_phrase": "Целевая фраза была: {answer}",
    },
    "nl": {
        "correct": "Correct!",
        "correct_answer": "Het juiste antwoord is: {answer}",
        "free_write_unavailable": "Het geschreven antwoord kan momenteel niet worden beoordeeld.",
        "good_pronunciation": "Goede uitspraak!",
        "target_phrase": "De doelzin was: {answer}",
    },
    "pl": {
        "correct": "Poprawnie!",
        "correct_answer": "Prawidlowa odpowiedz to: {answer}",
        "free_write_unavailable": "Nie mozna teraz ocenic odpowiedzi pisemnej.",
        "good_pronunciation": "Dobra wymowa!",
        "target_phrase": "Fraza docelowa to: {answer}",
    },
    "ro": {
        "correct": "Corect!",
        "correct_answer": "Raspunsul corect este: {answer}",
        "free_write_unavailable": "Nu s-a putut evalua raspunsul scris momentan.",
        "good_pronunciation": "Pronuntie buna!",
        "target_phrase": "Fraza tinta a fost: {answer}",
    },
    "tr": {
        "correct": "Doğru!",
        "correct_answer": "Doğru cevap: {answer}",
        "free_write_unavailable": "Yazılı cevap şu anda değerlendirilemedi.",
        "good_pronunciation": "Telaffuzunuz iyi!",
        "target_phrase": "Hedef ifade şuydu: {answer}",
    },
    "sv": {
        "correct": "Rätt!",
        "correct_answer": "Rätt svar: {answer}",
        "free_write_unavailable": "Det gick inte att bedöma det skriftliga svaret just nu.",
        "good_pronunciation": "Bra uttal!",
        "target_phrase": "Målfrasen var: {answer}",
    },
    "da": {
        "correct": "Rigtigt!",
        "correct_answer": "Det rigtige svar er: {answer}",
        "free_write_unavailable": "Det skriftlige svar kunne ikke vurderes lige nu.",
        "good_pronunciation": "God udtale!",
        "target_phrase": "Målfrasen var: {answer}",
    },
    "fi": {
        "correct": "Oikein!",
        "correct_answer": "Oikea vastaus: {answer}",
        "free_write_unavailable": "Kirjoitettua vastausta ei voitu arvioida juuri nyt.",
        "good_pronunciation": "Hyvä ääntäminen!",
        "target_phrase": "Tavoiteilmaus oli: {answer}",
    },
    "hr": {
        "correct": "Točno!",
        "correct_answer": "Točan odgovor: {answer}",
        "free_write_unavailable": "Pisani odgovor trenutačno nije bilo moguće ocijeniti.",
        "good_pronunciation": "Dobar izgovor!",
        "target_phrase": "Ciljani izraz bio je: {answer}",
    },
}


def _answer_feedback(feedback_language: str, key: str, *, answer: str = "") -> str:
    return _ANSWER_FEEDBACK[feedback_language][key].format(answer=answer)


def _feedback_answer_parts(exercise: Exercise) -> FeedbackAnswerParts | None:
    messages = _ANSWER_FEEDBACK.get(exercise.feedback_language or "")
    if not messages or not exercise.correct_answer:
        return None
    if exercise.exercise_type == "pronunciation":
        template = messages["target_phrase"]
    elif exercise.exercise_type in {"multiple_choice", "listening", "fill_blank"}:
        template = messages["correct_answer"]
    else:
        return None

    before, marker, after = template.partition("{answer}")
    if marker and exercise.feedback == before + exercise.correct_answer + after:
        return FeedbackAnswerParts(before=before, after=after)
    return None


def _exercise_has_technical_error(exercise: Exercise, content_exercise: dict | None = None) -> bool:
    if exercise.exercise_type == "listening":
        return not exercise_listening_ready(exercise, content_exercise or {})
    if not exercise.question.strip() or not exercise.correct_answer.strip():
        return True
    if exercise.exercise_type == "multiple_choice":
        options = [opt for opt in (exercise.options or []) if isinstance(opt, str) and opt.strip()]
        return len(options) < 2 or exercise.correct_answer not in options
    if exercise.exercise_type == "fill_blank":
        return "___" not in exercise.question
    return False


async def _get_lesson_for_user(
    lesson_id: int,
    user_id: int,
    db: AsyncSession,
    *,
    for_update: bool = False,
) -> Lesson:
    """Fetch a lesson and verify it belongs to the requesting user via its study plan."""
    from app.models.user_language import UserLanguage

    query = (
        select(Lesson)
        .join(StudyPlan, Lesson.study_plan_id == StudyPlan.id)
        .join(UserLanguage, StudyPlan.user_language_id == UserLanguage.id)
        .where(Lesson.id == lesson_id, UserLanguage.user_id == user_id)
    )
    if for_update:
        query = query.with_for_update(of=Lesson).execution_options(populate_existing=True)
    result = await db.execute(query)
    lesson = result.scalar_one_or_none()
    if not lesson:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lesson not found")
    return lesson


async def _get_exercise_content_entry(
    exercise: Exercise,
    lesson: Lesson,
    db: AsyncSession,
) -> tuple[dict, list, dict]:
    result = await db.execute(
        select(Exercise).where(Exercise.lesson_id == lesson.id).order_by(Exercise.id)
    )
    lesson_exercises = result.scalars().all()
    exercise_index = next(
        (index for index, item in enumerate(lesson_exercises) if item.id == exercise.id),
        None,
    )
    if exercise_index is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exercise not found")

    content = copy.deepcopy(lesson.content or {})
    content_exercises = content.get("exercises")
    if not isinstance(content_exercises, list):
        content_exercises = []
    while len(content_exercises) <= exercise_index:
        content_exercises.append({})

    content_exercise = content_exercises[exercise_index]
    if not isinstance(content_exercise, dict):
        content_exercise = {}
        content_exercises[exercise_index] = content_exercise

    return content, content_exercises, content_exercise


async def _get_exercise_index(exercise: Exercise, lesson: Lesson, db: AsyncSession) -> int:
    result = await db.execute(
        select(Exercise).where(Exercise.lesson_id == lesson.id).order_by(Exercise.id)
    )
    lesson_exercises = result.scalars().all()
    exercise_index = next(
        (index for index, item in enumerate(lesson_exercises) if item.id == exercise.id),
        None,
    )
    if exercise_index is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exercise not found")
    return exercise_index


def _exercise_source(exercise: Exercise, content_exercise: dict | None = None) -> dict:
    source = {
        "type": exercise.exercise_type,
        "question": exercise.question,
        "options": copy.deepcopy(exercise.options),
        "correct": exercise.correct_answer,
        "explanation": exercise.explanation,
    }
    if exercise.exercise_type == "listening":
        source["listening_text"] = copy.deepcopy((content_exercise or {}).get("listening_text"))
    return source


async def _lock_lesson_generation_context(
    db: AsyncSession,
    *,
    lesson_id: int,
    user_id: int,
    plan_id: int,
    native_language: str,
    target_language: str,
) -> Lesson:
    """Re-read ownership and generation context under the shared persistence lock."""
    lesson = await _get_lesson_for_user(lesson_id, user_id, db, for_update=True)
    current_native_language = await db.scalar(
        select(User.native_language).where(User.id == user_id)
    )
    current_target_language = await db.scalar(
        select(StudyPlan.target_language).where(StudyPlan.id == plan_id)
    )
    if (
        lesson.study_plan_id != plan_id
        or current_native_language != native_language
        or current_target_language != target_language
    ):
        raise ValueError("Lesson generation context changed")
    return lesson


def _require_regenerable_exercise(
    exercise: Exercise,
    lesson: Lesson,
    content_exercise: dict | None = None,
    *,
    after_generation: bool = False,
) -> None:
    if lesson.is_completed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Completed lesson exercises cannot be regenerated",
        )
    if exercise.answered_at is not None or exercise.score is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Answered exercises cannot be regenerated",
        )
    if exercise.exercise_type not in {
        "multiple_choice",
        "fill_blank",
        "free_write",
        "pronunciation",
        "listening",
    }:
        raise HTTPException(status_code=409, detail="Unsupported exercise type")
    if not _exercise_has_technical_error(exercise, content_exercise):
        raise HTTPException(
            status_code=(
                status.HTTP_409_CONFLICT if after_generation else status.HTTP_400_BAD_REQUEST
            ),
            detail="Exercise does not need regeneration",
        )


def _regeneration_inputs(
    lesson: Lesson,
    exercise: Exercise,
    content_exercise: dict | None = None,
    *,
    target_language: str,
    native_language: str,
) -> dict:
    content = lesson.content or {}
    return {
        "cefr_level": lesson.cefr_level,
        "lesson_type": lesson.lesson_type,
        "topic": lesson.title,
        "exercise_type": exercise.exercise_type,
        "lesson_explanation": copy.deepcopy(content.get("explanation")),
        "lesson_vocabulary": copy.deepcopy(content.get("vocabulary")),
        "invalid_exercise": _exercise_source(exercise, content_exercise),
        "target_language": target_language,
        "native_language": native_language,
    }


@router.get("/errors")
async def list_my_errors(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = 100,
) -> list[dict]:
    """The learner's own failed exercises (error notebook), most recent first."""
    rows = (
        await db.execute(
            select(Exercise, Lesson.title, Lesson.unit_id)
            .join(Lesson, Exercise.lesson_id == Lesson.id)
            .join(StudyPlan, Lesson.study_plan_id == StudyPlan.id)
            .where(
                StudyPlan.user_id == current_user.id,
                Exercise.score.is_not(None),
                Exercise.score < 1,
            )
            .order_by(Exercise.answered_at.desc().nulls_last(), Exercise.id.desc())
            .limit(max(1, min(limit, 200)))
        )
    ).all()
    return [
        {
            "exercise_id": exercise.id,
            "lesson_id": exercise.lesson_id,
            "lesson_title": title,
            "unit_id": unit_id,
            "exercise_type": exercise.exercise_type,
            "question": exercise.question,
            "options": exercise.options,
            "user_answer": exercise.user_answer,
            "correct_answer": exercise.correct_answer,
            "score": float(exercise.score) if exercise.score is not None else None,
            "explanation": exercise.explanation,
            "feedback": exercise.feedback,
        }
        for exercise, title, unit_id in rows
    ]


@router.post("/checkpoint")
@limiter.limit("5/minute")
async def start_checkpoint(
    request: Request,
    current_user: User = Depends(get_current_user),
    plan: StudyPlan = Depends(get_active_study_plan),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Generate a checkpoint lesson for a unit and return its lesson id.

    A checkpoint is a review-style generated lesson over the unit's grammar
    points. Its answers are recorded as ordinary exercise scores, so they
    feed the same recognition/production tallies used for aid fading.
    """
    from app.data.curriculum import get_curriculum_units

    body = await request.json()
    unit_id = str(body.get("unit_id") or "")

    unit = next(
        (u for u in get_curriculum_units(plan.cefr_level, plan.target_language)
         if u.id == unit_id),
        None,
    )
    if unit is None:
        raise HTTPException(status_code=404, detail="Unknown unit")

    week = (plan.progress_day // plan.days_per_week) + 1
    day = (plan.progress_day % plan.days_per_week) + 1
    content = await generate_lesson(
        cefr_level=plan.cefr_level,
        lesson_type="review",
        topic=f"Checkpoint: {unit.title}",
        week=week,
        day=day,
        unit_id=unit.id,
        grammar_points=unit.grammar_points,
        vocabulary_set_ids=unit.vocabulary_set_ids,
        target_language=plan.target_language,
        native_language=current_user.native_language,
    )
    content_dict = content.model_dump()
    lesson = Lesson(
        study_plan_id=plan.id,
        title=f"Checkpoint: {unit.title}",
        lesson_type="review",
        cefr_level=plan.cefr_level,
        week_number=week,
        day_number=day,
        unit_id=unit.id,
        content=content_dict,
    )
    db.add(lesson)
    await db.flush()
    for item in content_dict.get("exercises") or []:
        db.add(
            Exercise(
                lesson_id=lesson.id,
                exercise_type=item.get("type", "multiple_choice"),
                question=item.get("question", ""),
                options=item.get("options"),
                correct_answer=item.get("correct", ""),
                explanation=item.get("explanation"),
            )
        )
    await db.commit()
    return {"lesson_id": lesson.id, "title": lesson.title}


@router.get("/mastery")
async def list_grammar_mastery(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    """Per-grammar-point recognition/production tallies from scored exercises."""
    rows = (
        await db.execute(
            select(Lesson.content, Exercise.exercise_type, Exercise.score)
            .join(StudyPlan, Lesson.study_plan_id == StudyPlan.id)
            .join(Exercise, Exercise.lesson_id == Lesson.id)
            .where(
                StudyPlan.user_id == current_user.id,
                Exercise.score.is_not(None),
            )
        )
    ).all()

    recognition_types = {"multiple_choice", "listening"}
    production_types = {"fill_blank", "free_write", "pronunciation"}
    by_ref: dict[str, dict] = {}
    for content, exercise_type, score in rows:
        if not isinstance(content, dict):
            continue
        refs = content.get("grammar_refs") or []
        for ref in refs:
            bucket = by_ref.setdefault(
                ref,
                {
                    "grammar_ref": ref,
                    "recognition_correct": 0,
                    "recognition_total": 0,
                    "production_correct": 0,
                    "production_total": 0,
                },
            )
            if exercise_type in recognition_types:
                bucket["recognition_total"] += 1
                if float(score) >= 1:
                    bucket["recognition_correct"] += 1
            elif exercise_type in production_types:
                bucket["production_total"] += 1
                if float(score) >= 1:
                    bucket["production_correct"] += 1

    def _production_pct(entry: dict) -> float:
        total = entry["production_total"]
        return (entry["production_correct"] / total) if total else 1.0

    return sorted(
        by_ref.values(),
        key=lambda e: (_production_pct(e), -(e["production_total"] + e["recognition_total"])),
    )


@router.get("/shadowing-sentences")
async def list_shadowing_sentences(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = 10,
) -> list[dict]:
    """Example sentences from completed lessons, for shadowing practice."""
    result = await db.execute(
        select(Lesson.content, Lesson.title)
        .join(StudyPlan, Lesson.study_plan_id == StudyPlan.id)
        .where(StudyPlan.user_id == current_user.id, Lesson.is_completed.is_(True))
        .order_by(
            Lesson.week_number.desc(), Lesson.day_number.desc(), Lesson.id.desc()
        )
    )
    sentences: list[dict] = []
    seen: set[str] = set()
    for content, lesson_title in result.all():
        if not isinstance(content, dict):
            continue
        candidates: list[str] = []
        explanation = content.get("explanation") or {}
        for example in explanation.get("examples") or []:
            if isinstance(example, dict) and example.get("sentence"):
                candidates.append(str(example["sentence"]))
        for item in content.get("vocabulary") or []:
            if isinstance(item, dict) and item.get("example"):
                candidates.append(str(item["example"]))
        for sentence in candidates:
            key = sentence.strip().casefold()
            if key and key not in seen:
                seen.add(key)
                sentences.append(
                    {"text": sentence.strip(), "lesson_title": lesson_title}
                )
        if len(sentences) >= max(1, min(limit, 30)):
            break
    return sentences[: max(1, min(limit, 30))]


@router.get("/conjugation/verbs")
async def list_conjugation_verbs(
    current_user: User = Depends(get_current_user),
) -> list[dict]:
    """Verbs available to the conjugation drill."""
    from app.data.conjugation import VERBS

    return [
        {
            "infinitive": infinitive,
            "group": entry["group"],
            "reflexive": bool(entry.get("reflexive")),
            "display": f"se {infinitive}" if entry.get("reflexive") else infinitive,
        }
        for infinitive, entry in sorted(VERBS.items())
    ]


@router.get("/conjugation/mastery")
async def conjugation_mastery(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    """Per verb×tense attempt tallies for the conjugation drill."""
    rows = (
        await db.execute(
            select(
                ConjugationAttempt.infinitive,
                ConjugationAttempt.tense,
                ConjugationAttempt.person,
                ConjugationAttempt.correct,
            ).where(ConjugationAttempt.user_id == current_user.id)
        )
    ).all()
    grouped: dict[tuple[str, str, int], dict] = {}
    for infinitive, tense, person, correct in rows:
        bucket = grouped.setdefault(
            (infinitive, tense, person),
            {
                "infinitive": infinitive,
                "tense": tense,
                "person": person,
                "correct": 0,
                "total": 0,
            },
        )
        bucket["total"] += 1
        if correct:
            bucket["correct"] += 1
    return sorted(grouped.values(), key=lambda e: (-e["total"], e["infinitive"]))


@router.post("/conjugation/check")
@limiter.limit("60/minute")
async def check_conjugation(
    request: Request,
    current_user: User = Depends(get_current_user),
    plan: StudyPlan = Depends(get_active_study_plan),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Deterministically check one conjugated form (no LLM involved)."""
    from app.data.conjugation import PERSONS, TENSES, VERBS, conjugate

    body = await request.json()
    infinitive = str(body.get("infinitive") or "")
    tense = str(body.get("tense") or "")
    try:
        person = int(body.get("person"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="person must be an integer 0-5") from None
    answer = str(body.get("answer") or "")
    negative = bool(body.get("negative"))
    if (
        infinitive not in VERBS
        or tense not in TENSES
        or not (0 <= person <= 5)
        or (tense == "imperatif" and person not in (1, 3, 4))
    ):
        raise HTTPException(status_code=422, detail="Invalid verb, tense or person")

    expected = conjugate(infinitive, tense, person, negative=negative)

    def _norm(text: str) -> str:
        normalized = unicodedata.normalize("NFC", text).strip().lower()
        normalized = normalized.replace("j’", "je ").replace("j'", "je ")
        return " ".join(normalized.strip(".,!?;:").split())

    pronoun = PERSONS[person]
    if tense in ("infinitif_passe", "participe_present"):
        example = expected[:1].upper() + expected[1:] + "."
    elif pronoun == "je" and expected[:1] in "aeiouàâéèêëîïoôùû":
        example = f"j'{expected}."
    elif negative and expected.startswith("ne "):
        example = f"{pronoun} {expected}."
    else:
        example = f"{pronoun} {expected}."
    is_correct = _norm(answer) == _norm(expected)
    if body.get("record", True):
        db.add(
            ConjugationAttempt(
                user_id=current_user.id,
                study_plan_id=plan.id,
                infinitive=infinitive,
                tense=tense,
                person=person,
                correct=is_correct,
            )
        )
        await db.commit()
    return {
        "correct": is_correct,
        "expected": expected,
        "example_sentence": example,
        "person_label": pronoun,
    }


@router.get("/conjugation/progress")
async def conjugation_progress(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Qualitative progress aggregates for the conjugation setup screen.

    Returns accuracy ratios only; the frontend renders words/bands, never
    the numbers themselves.
    """
    from datetime import timedelta

    now = datetime.now(UTC).replace(tzinfo=None)
    recent_start = now - timedelta(days=28)
    previous_start = now - timedelta(days=56)
    rows = (
        await db.execute(
            select(
                ConjugationAttempt.tense,
                ConjugationAttempt.correct,
                ConjugationAttempt.created_at,
            ).where(ConjugationAttempt.user_id == current_user.id)
        )
    ).all()

    def _accuracy(items: list) -> float | None:
        if not items:
            return None
        return sum(1 for _, c, _ in items if c) / len(items)

    recent = [r for r in rows if r[2] >= recent_start]
    previous = [r for r in rows if previous_start <= r[2] < recent_start]
    by_tense: dict[str, dict] = {}
    for tense, correct, _ in rows:
        bucket = by_tense.setdefault(tense, {"tense": tense, "correct": 0, "total": 0})
        bucket["total"] += 1
        if correct:
            bucket["correct"] += 1
    return {
        "recent_accuracy": _accuracy(recent),
        "previous_accuracy": _accuracy(previous),
        "recent_attempts": len(recent),
        "by_tense": sorted(by_tense.values(), key=lambda e: e["tense"]),
    }


@router.get("/conjugation/table")
async def conjugation_table(
    infinitive: str,
    current_user: User = Depends(get_current_user),
) -> dict:
    """Full affirmative conjugation table for one verb (reference view)."""
    from app.data.conjugation import PERSONS, TENSES, VERBS, conjugate

    if infinitive not in VERBS:
        raise HTTPException(status_code=404, detail="Unknown verb")
    rows = []
    for tense in TENSES:
        forms = []
        for person in range(6):
            if tense == "imperatif" and person not in (1, 3, 4):
                forms.append(None)
                continue
            try:
                forms.append(conjugate(infinitive, tense, person))
            except Exception:
                forms.append(None)
        rows.append({"tense": tense, "forms": forms})
    return {
        "infinitive": infinitive,
        "reflexive": bool(VERBS[infinitive].get("reflexive")),
        "persons": PERSONS,
        "rows": rows,
    }


@router.post("/conjugation/prompt")
@limiter.limit("60/minute")
async def conjugation_prompt(
    request: Request,
    current_user: User = Depends(get_current_user),
) -> dict:
    """Aid material for one prompt: MCQ options and the paradigm stem.

    Deterministic from the conjugation engine. Records nothing: attempts
    are recorded only through /conjugation/check.
    """
    from app.data.conjugation import TENSES, VERBS, conjugate

    body = await request.json()
    infinitive = str(body.get("infinitive") or "")
    tense = str(body.get("tense") or "")
    try:
        person = int(body.get("person"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="person must be an integer 0-5") from None
    negative = bool(body.get("negative"))
    if (
        infinitive not in VERBS
        or tense not in TENSES
        or not (0 <= person <= 5)
        or (tense == "imperatif" and person not in (1, 3, 4))
    ):
        raise HTTPException(status_code=422, detail="Invalid verb, tense or person")

    def _try(inf: str, t: str, per: int) -> str | None:
        try:
            return conjugate(inf, t, per, negative=negative)
        except Exception:
            return None

    expected = conjugate(infinitive, tense, person, negative=negative)

    allowed = [1, 3, 4] if tense == "imperatif" else list(range(6))
    candidates: list[str] = []
    for per in allowed:
        if per != person:
            form = _try(infinitive, tense, per)
            if form:
                candidates.append(form)
    other_tenses = [t for t in TENSES if t != tense]
    random.shuffle(other_tenses)
    for t in other_tenses:
        if t == "imperatif" and person not in (1, 3, 4):
            continue
        form = _try(infinitive, t, person)
        if form:
            candidates.append(form)
    others_pool = [v for v in VERBS if v != infinitive]
    random.shuffle(others_pool)
    for inf in others_pool:
        form = _try(inf, tense, person)
        if form:
            candidates.append(form)
        if len(candidates) >= 6:
            break

    distractors: list[str] = []
    for form in candidates:
        if form != expected and form not in distractors:
            distractors.append(form)
        if len(distractors) == 3:
            break
    options = [expected, *distractors]
    random.shuffle(options)

    # Stem hint: longest common prefix of the affirmative paradigm forms.
    forms = []
    for per in allowed:
        form = _try(infinitive, tense, per)
        if form:
            cleaned = form
            for prefix in ("se ", "me ", "te ", "nous ", "vous ", "en "):
                if cleaned.startswith(prefix):
                    cleaned = cleaned[len(prefix):]
                    break
            forms.append(cleaned)
    stem_hint = None
    if forms:
        stem = forms[0]
        for form in forms[1:]:
            i = 0
            while i < len(stem) and i < len(form) and stem[i] == form[i]:
                i += 1
            stem = stem[:i]
        stem_hint = stem if len(stem) >= 2 else None

    return {"options": options, "stem_hint": stem_hint}


@router.get("/reading-diet")
async def list_reading_diet(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    """Graded-reading recommendations scored against completed-lesson vocabulary."""
    from app.data.reading_diet import READING_DIET

    result = await db.execute(
        select(Lesson.content)
        .join(StudyPlan, Lesson.study_plan_id == StudyPlan.id)
        .where(StudyPlan.user_id == current_user.id, Lesson.is_completed.is_(True))
    )
    known_words: set[str] = set()
    for (content,) in result.all():
        if not isinstance(content, dict):
            continue
        for item in content.get("vocabulary") or []:
            if isinstance(item, dict) and item.get("word"):
                known_words.add(str(item["word"]).strip().casefold())

    entries = []
    for entry in READING_DIET:
        keywords = entry["keywords"]
        matched = [word for word in keywords if word.casefold() in known_words]
        entries.append(
            {
                **entry,
                "known_pct": round(100 * len(matched) / len(keywords)) if keywords else 0,
                "matched_words": matched,
            }
        )
    entries.sort(key=lambda e: (-e["known_pct"], e["cefr_min"]))
    return entries


@router.post("/exercises/{exercise_id}/reset", response_model=ExerciseResponse)
async def reset_exercise(
    exercise_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ExerciseResponse:
    """Clear a previous attempt so the learner can retry the exercise.

    Used by the error notebook: retrying (and getting it right) removes the
    exercise from the notebook, which lists only score < 1 attempts.
    """
    exercise = await db.get(Exercise, exercise_id)
    if exercise is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exercise not found")
    await _get_lesson_for_user(exercise.lesson_id, current_user.id, db)
    exercise.user_answer = None
    exercise.score = None
    exercise.feedback = None
    exercise.corrections = None
    exercise.answered_at = None
    await db.commit()
    await db.refresh(exercise)
    return ExerciseResponse.model_validate(exercise)


@router.get("/{lesson_id}", response_model=LessonDetailResponse)
@limiter.limit("60/minute")
async def get_lesson(
    request: Request,
    lesson_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lesson = await _get_lesson_for_user(lesson_id, current_user.id, db)

    result = await db.execute(
        select(Exercise).where(Exercise.lesson_id == lesson_id).order_by(Exercise.id)
    )
    exercises = result.scalars().all()

    # Sanitize fill_blank exercises that were generated before constraint #6 was enforced:
    # if `question` is an instruction text (no ___) but `explanation` has the gapped sentence,
    # swap them so the user sees the sentence — without touching the DB.
    content_exercises = []
    if isinstance(lesson.content, dict) and isinstance(lesson.content.get("exercises"), list):
        content_exercises = lesson.content["exercises"]

    fixed: list[ExerciseResponse] = []
    for index, ex in enumerate(exercises):
        q, exp = normalized_exercise_text(ex)
        native_exp = None
        native_hint = None
        question_translation = None
        content_exercise = {}
        if index < len(content_exercises) and isinstance(content_exercises[index], dict):
            content_exercise = content_exercises[index]
            native_exp = content_exercises[index].get("native_explanation")
            native_hint = content_exercises[index].get("native_hint")
            question_translation = cached_question_translation(
                content_exercises[index], q, current_user.native_language
            )
        fixed.append(
            ExerciseResponse(
                id=ex.id,
                lesson_id=ex.lesson_id,
                exercise_type=ex.exercise_type,
                question=q,
                options=ex.options,
                correct_answer=ex.correct_answer,
                user_answer=ex.user_answer,
                score=ex.score,
                feedback=ex.feedback,
                feedback_language=ex.feedback_language,
                feedback_answer_parts=_feedback_answer_parts(ex),
                corrections=ex.corrections,
                explanation=exp,
                native_explanation=native_exp if isinstance(native_exp, str) else None,
                native_hint=native_hint if isinstance(native_hint, str) else None,
                question_translation=question_translation,
                listening_text=exercise_listening_text(ex, content_exercise),
                listening_ready=exercise_listening_ready(ex, content_exercise),
                question_translation_language=(
                    current_user.native_language if question_translation else None
                ),
                answered_at=ex.answered_at,
            )
        )

    plan = await db.get(StudyPlan, lesson.study_plan_id)
    return LessonDetailResponse(
        lesson=lesson, exercises=fixed, target_language=plan.target_language
    )


@router.post("/{lesson_id}/start", response_model=LessonResponse)
@limiter.limit("60/minute")
async def start_lesson(
    request: Request,
    lesson_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lesson = await _get_lesson_for_user(lesson_id, current_user.id, db)
    return lesson


@router.post("/{lesson_id}/complete", response_model=LessonResponse)
@limiter.limit("60/minute")
async def complete_lesson(
    request: Request,
    lesson_id: int,
    current_user: User = Depends(get_current_user),
    redis: Redis = Depends(get_redis),
    db: AsyncSession = Depends(get_db),
):
    lesson = await _get_lesson_for_user(lesson_id, current_user.id, db, for_update=True)

    already_completed = lesson.is_completed
    if not already_completed:
        await check_subscription_or_freemium_access("lessons", redis, current_user)

    # A historical completion keeps its timestamp; newly claimed milestones use
    # this request's UTC day rather than backdating rewards to that old timestamp.
    completed_at = datetime.now(UTC).replace(tzinfo=None)
    activity_date = completed_at.date()

    if not already_completed:
        lesson.is_completed = True
        lesson.completed_at = completed_at

        await update_daily_progress(
            db,
            current_user.id,
            lesson_completed=True,
            skill=lesson.lesson_type,
            study_plan_id=lesson.study_plan_id,
            activity_date=activity_date,
            commit=False,
        )

        if lesson.unit_id:
            from app.data.curriculum import get_curriculum_units  # noqa: PLC0415
            from app.models.study_plan import StudyPlan  # noqa: PLC0415

            plan = await db.get(StudyPlan, lesson.study_plan_id)
            if plan:
                for u in get_curriculum_units(plan.cefr_level, plan.target_language):
                    if u.id == lesson.unit_id:
                        # Score this lesson: average of answered exercises
                        result_ex = await db.execute(
                            select(Exercise).where(
                                Exercise.lesson_id == lesson.id,
                                Exercise.score.is_not(None),
                            )
                        )
                        exercises = result_ex.scalars().all()
                        lesson_score = (
                            sum(e.score for e in exercises if e.score is not None) / len(exercises)
                            if exercises
                            else 0.5
                        )
                        await upsert_unit_competency(
                            db,
                            current_user.id,
                            unit_id=lesson.unit_id,
                            competency_texts=u.competency_checklist,
                            lesson_score=lesson_score,
                            study_plan_id=lesson.study_plan_id,
                        )
                        break

    if lesson.unit_id:
        await reward_plan_completion(
            db,
            current_user.id,
            lesson.study_plan_id,
            unit_id=lesson.unit_id,
            activity_date=activity_date,
        )
    await reward_plan_completion(
        db, current_user.id, lesson.study_plan_id, activity_date=activity_date
    )

    await db.commit()
    if not already_completed:
        enqueue_analytics(
            request,
            record_learning_event,
            LearningEvent.LESSON_COMPLETED,
            source_id=lesson.id,
            user_agent=request.headers.get("user-agent", ""),
        )
    await db.refresh(lesson)

    # Record freemium lesson usage only after the database transaction succeeds.
    from app.services.freemium_service import maybe_record_freemium_usage

    if not already_completed:
        await maybe_record_freemium_usage(current_user, "lessons")

    return lesson


PRODUCTION_EXERCISE_TYPES = {"fill_blank", "free_write", "pronunciation"}


async def _sync_grammar_flashcard(
    db: AsyncSession, exercise: Exercise, lesson: Lesson, plan: StudyPlan, user_id: int
) -> None:
    """Keep an SRS grammar-production card in step with this exercise's outcome.

    A failed production attempt creates (or revives) a card whose front is the
    exercise prompt and whose answer is the correct form; a later correct
    attempt suspends it. Multiple-choice (recognition) never creates cards.
    """
    if exercise.exercise_type not in PRODUCTION_EXERCISE_TYPES:
        return
    prompt_word = exercise.question.strip()[:100]
    if not prompt_word:
        return
    existing = (
        await db.scalars(
            select(Flashcard).where(
                Flashcard.user_id == user_id,
                Flashcard.study_plan_id == plan.id,
                Flashcard.word == prompt_word,
                Flashcard.source == "grammar_error",
            )
        )
    ).first()
    score = float(exercise.score or 0)
    if score >= 1:
        if existing is not None:
            existing.is_suspended = True
        return
    if existing is not None:
        existing.is_suspended = False
        return
    filled = (
        exercise.question.replace("___", exercise.correct_answer, 1)
        if "___" in exercise.question
        else exercise.correct_answer
    )
    db.add(
        Flashcard(
            user_id=user_id,
            study_plan_id=plan.id,
            word=prompt_word,
            definition=(exercise.explanation or exercise.feedback or "")[:1000],
            example_sentence=filled[:1000],
            translation=exercise.correct_answer[:255],
            source="grammar_error",
        )
    )


@router.post("/exercises/{exercise_id}/answer", response_model=ExerciseAnswerResponse)
@limiter.limit("20/minute")
async def answer_exercise(
    request: Request,
    exercise_id: int,
    data: ExerciseAnswerRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    exercise = await db.get(Exercise, exercise_id)
    if not exercise:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exercise not found")

    lesson = await _get_lesson_for_user(
        exercise.lesson_id, current_user.id, db, for_update=exercise.exercise_type == "listening"
    )
    if exercise.exercise_type == "listening":
        exercise = await db.get(Exercise, exercise_id, populate_existing=True, with_for_update=True)
        if exercise is None or exercise.lesson_id != lesson.id:
            raise HTTPException(status_code=404, detail="Exercise not found")

    plan = await db.get(StudyPlan, lesson.study_plan_id)
    if not plan:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Study plan not found for lesson",
        )
    target_language = plan.target_language
    native_language = current_user.native_language
    feedback_language = native_language if native_language in _ANSWER_FEEDBACK else "en"

    if exercise.answered_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Exercise already answered"
        )

    if exercise.exercise_type == "listening":
        _, _, content_exercise = await _get_exercise_content_entry(exercise, lesson, db)
        if not exercise_listening_ready(exercise, content_exercise):
            raise HTTPException(status_code=409, detail="Listening exercise needs regeneration")
        if data.answer not in exercise.options:
            raise HTTPException(status_code=422, detail="Answer must match one option exactly")
        is_correct = data.answer == exercise.correct_answer
        exercise.score = 1.0 if is_correct else 0.0
        exercise.feedback = (
            _answer_feedback(feedback_language, "correct")
            if is_correct
            else _answer_feedback(
                feedback_language,
                "correct_answer",
                answer=exercise.correct_answer,
            )
        )
    elif exercise.exercise_type == "free_write":
        prompt = exercise.question
        # Bug 4: use exercise-specific criteria from options if available
        criteria = [opt for opt in (exercise.options or []) if isinstance(opt, str) and opt.strip()]
        if not criteria:
            criteria = ["grammar", "spelling", "coherence"]
        try:
            eval_result = await evaluate_free_write(
                cefr_level=lesson.cefr_level,
                prompt=prompt,
                criteria=criteria,
                answer=data.answer,
                target_language=target_language,
                native_language=feedback_language,
            )
            sco = eval_result.score if hasattr(eval_result, "score") else eval_result["score"]
            fb = (
                eval_result.feedback
                if hasattr(eval_result, "feedback")
                else eval_result["feedback"]
            )
            corr = (
                eval_result.corrections
                if hasattr(eval_result, "corrections")
                else eval_result.get("corrections") or []
            )
            exercise.score = sco
            exercise.feedback = fb
            exercise.corrections = [
                item.model_dump() if isinstance(item, FreeWriteCorrection) else item
                for item in corr
            ] or None
        except LLMTimeoutError, LLMUnavailableError, LLMError:
            exercise.score = 0.5
            exercise.feedback = _answer_feedback(feedback_language, "free_write_unavailable")
    elif exercise.exercise_type == "fill_blank":
        # Deterministic first: exact normalised match needs no model (instant,
        # free, works offline). The LLM only rescues near-misses (leniency for
        # spelling variants) when the deterministic check fails.
        # NFC also maps the Greek question mark (U+037E) to a semicolon.
        endings = ".,!?;" if target_language == "el-GR" else ".,!?"
        ua = unicodedata.normalize("NFC", data.answer).strip().lower().rstrip(endings)
        ca = (
            unicodedata.normalize("NFC", exercise.correct_answer)
            .strip()
            .lower()
            .rstrip(endings)
        )
        alternatives = [a.strip() for a in ca.split("/")]
        if ua == ca or ua in alternatives:
            exercise.score = 1.0
            exercise.feedback = _answer_feedback(feedback_language, "correct")
        else:
            try:
                eval_result = await evaluate_fill_blank(
                    cefr_level=lesson.cefr_level,
                    question=exercise.question,
                    correct_answer=exercise.correct_answer,
                    student_answer=data.answer,
                    target_language=target_language,
                    native_language=feedback_language,
                )
                exercise.score = eval_result.score
                exercise.feedback = eval_result.feedback
            except LLMTimeoutError, LLMUnavailableError, LLMError:
                exercise.score = 0.0
                exercise.feedback = _answer_feedback(
                    feedback_language,
                    "correct_answer",
                    answer=exercise.correct_answer,
                )
    elif exercise.exercise_type == "pronunciation":
        transcription = data.answer
        # Deterministic first (normalised comparison); LLM only for near-misses
        # where STT transcription noise may hide a correct attempt.
        target_norm = unicodedata.normalize("NFC", exercise.correct_answer)
        answer_norm = unicodedata.normalize("NFC", transcription)
        norm_target = re.sub(r"[^\w\s]", "", target_norm).strip().lower()
        norm_answer = re.sub(r"[^\w\s]", "", answer_norm).strip().lower()
        if (
            norm_target == norm_answer
            or norm_target in norm_answer
            or norm_answer in norm_target
        ):
            exercise.score = 1.0
            exercise.feedback = _answer_feedback(feedback_language, "good_pronunciation")
        else:
            try:
                eval_result = await evaluate_pronunciation(
                    cefr_level=lesson.cefr_level,
                    target=exercise.correct_answer,
                    transcription=transcription,
                    target_language=target_language,
                    native_language=feedback_language,
                )
                exercise.score = eval_result.score
                exercise.feedback = eval_result.feedback
            except LLMTimeoutError, LLMUnavailableError, LLMError:
                exercise.score = 0.0
                exercise.feedback = _answer_feedback(
                    feedback_language,
                    "target_phrase",
                    answer=exercise.correct_answer,
                )
    elif exercise.exercise_type == "multiple_choice":
        user_ans = data.answer.strip().lower()
        correct_ans = exercise.correct_answer.strip().lower()
        # Compatibility: old exercises may store correct_answer as bare letter ("a")
        # while clients now submit full option text ("a. works"). Accept both.
        _stripped = re.sub(r"^[a-z]\. *", "", user_ans)
        is_correct = (
            user_ans == correct_ans
            or _stripped == correct_ans
            or user_ans == re.sub(r"^[a-z]\. *", "", correct_ans)
        )
        exercise.score = 1.0 if is_correct else 0.0
        exercise.feedback = (
            _answer_feedback(feedback_language, "correct")
            if is_correct
            else _answer_feedback(
                feedback_language,
                "correct_answer",
                answer=exercise.correct_answer,
            )
        )
    else:
        raise HTTPException(status_code=409, detail="Unsupported exercise type")

    exercise.user_answer = data.answer
    exercise.feedback_language = feedback_language
    exercise.answered_at = datetime.now(UTC).replace(tzinfo=None)
    await _sync_grammar_flashcard(db, exercise, lesson, plan, current_user.id)
    await db.commit()
    await db.refresh(exercise)

    await update_daily_progress(
        db,
        current_user.id,
        exercise_correct=exercise.score >= 0.5,
        skill=lesson.lesson_type,
        skill_score=exercise.score,
        study_plan_id=lesson.study_plan_id,
    )

    return ExerciseAnswerResponse(
        id=exercise.id,
        score=exercise.score,
        feedback=exercise.feedback,
        feedback_language=exercise.feedback_language,
        feedback_answer_parts=_feedback_answer_parts(exercise),
        correct_answer=exercise.correct_answer,
        corrections=exercise.corrections,
    )


@router.post("/exercises/{exercise_id}/regenerate", response_model=ExerciseResponse)
@limiter.limit("5/hour")
async def regenerate_invalid_exercise(
    request: Request,
    exercise_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    exercise = await db.get(Exercise, exercise_id)
    if not exercise:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exercise not found")

    lesson = await _get_lesson_for_user(exercise.lesson_id, current_user.id, db)
    _, _, content_exercise = await _get_exercise_content_entry(exercise, lesson, db)
    _require_regenerable_exercise(exercise, lesson, content_exercise)

    plan = await db.get(StudyPlan, lesson.study_plan_id)
    if not plan:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Study plan not found for lesson",
        )

    user_id, lesson_id, plan_id = current_user.id, lesson.id, plan.id
    native_language, target_language = current_user.native_language, plan.target_language
    generation_inputs = _regeneration_inputs(
        lesson,
        exercise,
        content_exercise,
        target_language=target_language,
        native_language=native_language,
    )
    await db.commit()
    deadline = asyncio.get_running_loop().time() + LESSON_HELP_TIMEOUT_SECONDS
    try:
        async with asyncio.timeout_at(deadline):
            regenerated = await regenerate_exercise(**generation_inputs)

        lesson = await _lock_lesson_generation_context(
            db,
            lesson_id=lesson_id,
            user_id=user_id,
            plan_id=plan_id,
            native_language=native_language,
            target_language=target_language,
        )
        # Answers update the exercise independently of lesson JSON. Lock that row
        # too so none can commit between the unanswered check and replacement.
        exercise = await db.get(Exercise, exercise_id, populate_existing=True, with_for_update=True)
        if exercise is None or exercise.lesson_id != lesson_id:
            raise HTTPException(status_code=404, detail="Exercise not found")
        content, content_exercises, content_exercise = await _get_exercise_content_entry(
            exercise, lesson, db
        )
        _require_regenerable_exercise(exercise, lesson, content_exercise, after_generation=True)
        if (
            _regeneration_inputs(
                lesson,
                exercise,
                content_exercise,
                target_language=target_language,
                native_language=native_language,
            )
            != generation_inputs
        ):
            raise ValueError("Exercise source changed during regeneration")

        exercise_index = await _get_exercise_index(exercise, lesson, db)
        exercise.question = regenerated.question
        exercise.options = regenerated.options
        exercise.correct_answer = regenerated.correct
        exercise.explanation = regenerated.explanation
        exercise.feedback = None
        exercise.feedback_language = None
        exercise.corrections = None
        exercise.user_answer = None
        exercise.score = None
        exercise.answered_at = None

        content_exercises[exercise_index] = regenerated.model_dump()
        stamp_question_translation(content_exercises[exercise_index], native_language)
        content["exercises"] = content_exercises
        lesson.content = content
        await db.commit()
    except HTTPException:
        await db.rollback()
        raise
    except (LLMError, ValueError, TimeoutError) as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not regenerate exercise at this time",
        ) from exc

    return ExerciseResponse(
        id=exercise.id,
        lesson_id=exercise.lesson_id,
        exercise_type=exercise.exercise_type,
        question=exercise.question,
        options=exercise.options,
        correct_answer=exercise.correct_answer,
        user_answer=exercise.user_answer,
        score=exercise.score,
        feedback=exercise.feedback,
        feedback_language=exercise.feedback_language,
        explanation=exercise.explanation,
        native_explanation=regenerated.native_explanation,
        native_hint=regenerated.native_hint,
        listening_text=exercise_listening_text(exercise, content_exercises[exercise_index]),
        listening_ready=exercise_listening_ready(exercise, content_exercises[exercise_index]),
        question_translation=content_exercises[exercise_index].get("question_translation"),
        question_translation_language=content_exercises[exercise_index].get(
            "question_translation_language"
        ),
        answered_at=exercise.answered_at,
    )


@router.post("/exercises/{exercise_id}/native-explanation")
@limiter.limit("10/minute")
async def generate_exercise_native_explanation(
    request: Request,
    exercise_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _generate_exercise_native_help(
        exercise_id, current_user, db, field="native_explanation"
    )


async def _generate_exercise_native_help(
    exercise_id: int,
    current_user: User,
    db: AsyncSession,
    *,
    field: Literal["native_explanation", "native_hint"],
) -> dict:
    exercise = await db.get(Exercise, exercise_id)
    if not exercise:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exercise not found")

    lesson = await _get_lesson_for_user(exercise.lesson_id, current_user.id, db)
    _, _, content_exercise = await _get_exercise_content_entry(exercise, lesson, db)

    if exercise.exercise_type == "listening" and not exercise_listening_ready(
        exercise, content_exercise
    ):
        raise HTTPException(status_code=409, detail="Listening exercise needs regeneration")

    cached = content_exercise.get(field)
    if isinstance(cached, str) and cached.strip():
        return {field: cached}

    if field == "native_explanation" and not exercise.explanation:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Exercise has no explanation to translate",
        )

    plan = await db.get(StudyPlan, lesson.study_plan_id)
    target_language = plan.target_language if plan else "en-GB"

    from app.services.prompts.lesson import (
        build_native_exercise_explanation_on_demand_prompt,
        build_native_exercise_hint_on_demand_prompt,
    )

    user_id, lesson_id, plan_id = current_user.id, lesson.id, lesson.study_plan_id
    native_language = current_user.native_language
    source = _exercise_source(exercise, content_exercise)
    prompt_inputs = {
        "target_language_name": get_language_name(target_language),
        "native_language_name": get_native_language_name(native_language),
        "exercise_type": source["type"],
        "question": source["question"],
        "correct_answer": source["correct"],
        "explanation": source["explanation"] or "",
        "listening_text": source.get("listening_text"),
    }
    if field == "native_hint":
        prompt = build_native_exercise_hint_on_demand_prompt(
            **prompt_inputs, options=json.dumps(source["options"] or [], ensure_ascii=False)
        )
        schema = NativeExerciseHintResponse
        error_detail = "Could not generate native exercise hint at this time"
    else:
        prompt = build_native_exercise_explanation_on_demand_prompt(**prompt_inputs)
        schema = NativeExerciseExplanationResponse
        error_detail = "Could not generate native exercise explanation at this time"

    await db.commit()
    deadline = asyncio.get_running_loop().time() + LESSON_HELP_TIMEOUT_SECONDS
    try:
        async with asyncio.timeout_at(deadline):
            generated = await llm_adapter.structured_output(
                [{"role": "user", "content": prompt}], schema, deadline=deadline
            )
        text = getattr(generated, field)
        if field == "native_hint" and hint_reveals_answer(text, source["correct"]):
            raise LLMError("Generated hint revealed the answer")

        lesson = await _lock_lesson_generation_context(
            db,
            lesson_id=lesson_id,
            user_id=user_id,
            plan_id=plan_id,
            native_language=native_language,
            target_language=target_language,
        )
        exercise = await db.get(Exercise, exercise_id, populate_existing=True)
        if exercise is None or exercise.lesson_id != lesson_id:
            raise HTTPException(status_code=404, detail="Exercise not found")
        content, content_exercises, content_exercise = await _get_exercise_content_entry(
            exercise, lesson, db
        )
        if _exercise_source(exercise, content_exercise) != source or (
            exercise.exercise_type == "listening"
            and not exercise_listening_ready(exercise, content_exercise)
        ):
            raise ValueError("Exercise source changed")
        cached = content_exercise.get(field)
        if isinstance(cached, str) and cached.strip():
            text = cached
        else:
            content_exercise[field] = text
            content["exercises"] = content_exercises
            lesson.content = content
        await db.commit()
    except HTTPException:
        await db.rollback()
        raise
    except (LLMError, ValueError, TimeoutError) as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=error_detail,
        ) from exc

    return {field: text}


@router.post("/exercises/{exercise_id}/native-hint")
@limiter.limit("10/minute")
async def generate_exercise_native_hint(
    request: Request,
    exercise_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _generate_exercise_native_help(exercise_id, current_user, db, field="native_hint")


@router.post(
    "/exercises/{exercise_id}/question-translation", response_model=QuestionTranslationResponse
)
@limiter.limit("10/minute")
async def translate_exercise_question(
    request: Request,
    exercise_id: Annotated[int, Path(ge=1, le=2_147_483_647)],
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    exercise = await db.get(Exercise, exercise_id)
    if not exercise:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exercise not found")

    lesson = await _get_lesson_for_user(exercise.lesson_id, current_user.id, db)
    native_language = current_user.native_language
    if not native_language:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Native language is required"
        )
    question, _ = normalized_exercise_text(exercise)
    _, _, content_exercise = await _get_exercise_content_entry(exercise, lesson, db)
    translation = cached_question_translation(content_exercise, question, native_language)
    if translation is None:
        plan = await db.get(StudyPlan, lesson.study_plan_id)
        if not plan:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Study plan not found for lesson",
            )
        from app.services.prompts.lesson import build_question_translation_prompt

        prompt = build_question_translation_prompt(
            target_language_name=get_language_name(plan.target_language),
            native_language_name=get_native_language_name(native_language),
            exercise_type=exercise.exercise_type,
            question=question,
        )
        user_id, lesson_id, plan_id = current_user.id, lesson.id, lesson.study_plan_id
        target_language = plan.target_language
        exercise_type = exercise.exercise_type
        # End the read-only transaction without expiring the request's loaded objects.
        await db.commit()
        deadline = asyncio.get_running_loop().time() + QUESTION_TRANSLATION_TIMEOUT_SECONDS
        try:
            async with asyncio.timeout_at(deadline):
                result = await llm_adapter.structured_output(
                    [{"role": "user", "content": prompt}],
                    NativeQuestionTranslation,
                    deadline=deadline,
                )
            translation = result.question_translation
            if not valid_question_translation(question, translation):
                raise ValueError("Question translation must preserve blanks")

            # Only persistence shares the native-help/regeneration lock. Re-read JSON
            # and the exercise after acquiring it; generation may have outlived either.
            try:
                lesson = await _lock_lesson_generation_context(
                    db,
                    lesson_id=lesson_id,
                    user_id=user_id,
                    plan_id=plan_id,
                    native_language=native_language,
                    target_language=target_language,
                )
            except HTTPException as exc:
                if exc.status_code != status.HTTP_404_NOT_FOUND:
                    raise
                raise ValueError("Question translation context changed") from exc
            exercise = await db.get(Exercise, exercise_id, populate_existing=True)
            if (
                exercise is None
                or exercise.lesson_id != lesson_id
                or exercise.exercise_type != exercise_type
                or normalized_exercise_text(exercise)[0] != question
            ):
                raise ValueError("Question translation context changed")
            content, content_exercises, content_exercise = await _get_exercise_content_entry(
                exercise, lesson, db
            )
            cached = cached_question_translation(content_exercise, question, native_language)
            if cached is not None:
                translation = cached
            else:
                content_exercise["question_translation"] = translation
                content_exercise["question_translation_source"] = question
                content_exercise["question_translation_language"] = native_language
                content["exercises"] = content_exercises
                lesson.content = content
            await db.commit()
        except (LLMError, ValueError, TimeoutError) as exc:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Could not translate exercise question at this time",
            ) from exc

    return QuestionTranslationResponse(
        question=question,
        question_translation=translation,
        question_translation_language=native_language,
    )


@router.post("/{lesson_id}/native-explanation")
@limiter.limit("10/minute")
async def generate_native_explanation(
    request: Request,
    lesson_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lesson = await _get_lesson_for_user(lesson_id, current_user.id, db)

    content = copy.deepcopy(lesson.content or {})
    if content.get("native_explanation"):
        return {"native_explanation": content["native_explanation"]}

    explanation = content.get("explanation")
    if not explanation or not isinstance(explanation, dict):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Lesson has no explanation to translate",
        )

    plan = await db.get(StudyPlan, lesson.study_plan_id)
    target_language = plan.target_language if plan else "en-GB"

    from app.services.prompts.lesson import build_native_explanation_on_demand_prompt

    prompt = build_native_explanation_on_demand_prompt(
        target_language_name=get_language_name(target_language),
        native_language_name=get_native_language_name(current_user.native_language),
        source_explanation=json.dumps(explanation, ensure_ascii=False),
    )

    user_id, plan_id = current_user.id, lesson.study_plan_id
    native_language = current_user.native_language
    await db.commit()
    deadline = asyncio.get_running_loop().time() + LESSON_HELP_TIMEOUT_SECONDS
    try:
        async with asyncio.timeout_at(deadline):
            result = await llm_adapter.structured_output(
                [{"role": "user", "content": prompt}],
                NativeExplanationResponse,
                deadline=deadline,
            )
        native_exp: dict = result.model_dump() if hasattr(result, "model_dump") else result
        lesson = await _lock_lesson_generation_context(
            db,
            lesson_id=lesson_id,
            user_id=user_id,
            plan_id=plan_id,
            native_language=native_language,
            target_language=target_language,
        )
        content = copy.deepcopy(lesson.content or {})
        if content.get("explanation") != explanation:
            raise ValueError("Lesson explanation changed")
        if content.get("native_explanation"):
            native_exp = content["native_explanation"]
        else:
            content["native_explanation"] = native_exp
            lesson.content = content
        await db.commit()
    except HTTPException:
        await db.rollback()
        raise
    except (LLMError, ValueError, TimeoutError) as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not generate native explanation at this time",
        ) from exc

    return {"native_explanation": native_exp}

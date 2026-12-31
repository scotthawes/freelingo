"""Conjugation engine + drill endpoints (aid ladder support)."""

import pytest

from app.data.conjugation import conjugate


def test_re_futur_stem_drops_final_e():
    assert conjugate("vendre", "futur", 0) == "vendrai"
    assert conjugate("vendre", "futur", 4) == "vendrez"
    assert conjugate("attendre", "conditionnel", 2) == "attendrait"
    assert conjugate("perdre", "futur", 5) == "perdront"


def test_regular_futur_stems_unchanged():
    assert conjugate("parler", "futur", 0) == "parlerai"
    assert conjugate("finir", "futur", 0) == "finirai"
    assert conjugate("être", "futur", 0) == "serai"
    assert conjugate("aller", "futur", 0) == "irai"


def test_imperatif_persons_and_participe_present():
    assert conjugate("parler", "imperatif", 1) == "parle"
    assert conjugate("parler", "imperatif", 3) == "parlons"
    assert conjugate("aller", "imperatif", 1) == "va"
    assert conjugate("être", "participe_present", 3) == "en étant"


@pytest.mark.asyncio
async def test_prompt_endpoint_options_and_stem(client, test_user):
    user, headers = test_user
    response = await client.post(
        "/api/lessons/conjugation/prompt",
        headers=headers,
        json={
            "infinitive": "parler",
            "tense": "imparfait",
            "person": 3,
            "negative": False,
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert len(data["options"]) == 4
    assert len(set(data["options"])) == 4
    assert "parlions" in data["options"]
    assert data["stem_hint"] == "parl"


@pytest.mark.asyncio
async def test_prompt_endpoint_rejects_invalid(client, test_user):
    user, headers = test_user
    response = await client.post(
        "/api/lessons/conjugation/prompt",
        headers=headers,
        json={
            "infinitive": "nosuchverb",
            "tense": "imparfait",
            "person": 3,
            "negative": False,
        },
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_check_record_flag_and_mastery_person_grouping(
    client, test_user_with_plan
):
    user, headers = test_user_with_plan
    body = {
        "infinitive": "parler",
        "tense": "imparfait",
        "person": 3,
        "answer": "parlions",
        "negative": False,
    }
    first = await client.post(
        "/api/lessons/conjugation/check", headers=headers, json=body
    )
    assert first.status_code == 200
    assert first.json()["correct"] is True

    # Correction retype: must not record a second attempt.
    retype = await client.post(
        "/api/lessons/conjugation/check",
        headers=headers,
        json={**body, "record": False},
    )
    assert retype.status_code == 200

    mastery = await client.get(
        "/api/lessons/conjugation/mastery", headers=headers
    )
    assert mastery.status_code == 200
    entries = [
        e
        for e in mastery.json()
        if e["infinitive"] == "parler" and e["tense"] == "imparfait"
    ]
    assert len(entries) == 1
    assert entries[0]["person"] == 3
    assert entries[0]["total"] == 1
    assert entries[0]["correct"] == 1


@pytest.mark.asyncio
async def test_progress_endpoint_aggregates(client, test_user_with_plan):
    user, headers = test_user_with_plan
    await client.post(
        "/api/lessons/conjugation/check",
        headers=headers,
        json={
            "infinitive": "finir",
            "tense": "present",
            "person": 0,
            "answer": "finis",
            "negative": False,
        },
    )
    await client.post(
        "/api/lessons/conjugation/check",
        headers=headers,
        json={
            "infinitive": "finir",
            "tense": "present",
            "person": 0,
            "answer": "wrong",
            "negative": False,
        },
    )
    response = await client.get(
        "/api/lessons/conjugation/progress", headers=headers
    )
    assert response.status_code == 200
    data = response.json()
    assert data["recent_attempts"] == 2
    assert data["recent_accuracy"] == 0.5
    by_tense = {e["tense"]: e for e in data["by_tense"]}
    assert by_tense["present"]["total"] == 2
    assert by_tense["present"]["correct"] == 1


@pytest.mark.asyncio
async def test_table_endpoint(client, test_user):
    user, headers = test_user
    response = await client.get(
        "/api/lessons/conjugation/table?infinitive=vendre", headers=headers
    )
    assert response.status_code == 200
    data = response.json()
    assert data["persons"] == ["je", "tu", "il", "nous", "vous", "ils"]
    rows = {r["tense"]: r["forms"] for r in data["rows"]}
    assert rows["futur"][0] == "vendrai"
    assert rows["futur"][4] == "vendrez"
    assert rows["imperatif"][0] is None
    assert rows["imperatif"][1] == "vends"

"""Calendar tags: shared per dashboard, one per event, resolved into every read."""

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.activity import ActivityEvent
from app.models.calendar import CalendarTag
from tests.helpers import MemberFactory, create_calendar_event, create_dashboard, share_dashboard

_WINDOW = {"window_start": "2026-04-01T00:00:00+00:00", "window_end": "2026-05-01T00:00:00+00:00"}


async def _create_tag(client: AsyncClient, dashboard_id: str, *, name: str = "Bills", color: str = "amber") -> dict:
    resp = await client.post("/api/calendar/tags", json={"dashboard_id": dashboard_id, "name": name, "color": color})
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_a_tag_rides_every_occurrence_and_follows_a_rename(auth_client: AsyncClient) -> None:
    dashboard = await create_dashboard(auth_client)
    tag = await _create_tag(auth_client, dashboard["id"], name="  Bills ")
    assert tag["name"] == "Bills"
    event = await create_calendar_event(
        auth_client,
        dashboard["id"],
        tag_id=tag["id"],
        recurrence={"frequency": "weekly", "interval": 1, "by_weekday": [4]},
    )
    assert event["tag"] == tag

    patched = await auth_client.patch(f"/api/calendar/tags/{tag['id']}", json={"name": "Payments", "color": "blue"})
    assert patched.status_code == 200, patched.text

    occurrences = (await auth_client.get("/api/calendar/events", params=_WINDOW)).json()
    assert len(occurrences) >= 3
    assert all(o["tag"] == {"id": tag["id"], "name": "Payments", "color": "blue"} for o in occurrences)


async def test_patching_an_event_keeps_an_unnamed_tag_and_null_clears_it(auth_client: AsyncClient) -> None:
    dashboard = await create_dashboard(auth_client)
    tag = await _create_tag(auth_client, dashboard["id"])
    event = await create_calendar_event(auth_client, dashboard["id"], tag_id=tag["id"])
    url = f"/api/calendar/events/{event['id']}"

    assert (await auth_client.patch(url, json={"title": "Renamed"})).json()["tag"] == tag
    assert (await auth_client.patch(url, json={"tag_id": None})).json()["tag"] is None
    assert (await auth_client.patch(url, json={"tag_id": tag["id"]})).json()["tag"] == tag


async def test_a_tag_from_another_dashboard_is_refused(auth_client: AsyncClient) -> None:
    dashboard = await create_dashboard(auth_client)
    other = await create_dashboard(auth_client, name="Other")
    foreign = await _create_tag(auth_client, other["id"])
    event = await create_calendar_event(auth_client, dashboard["id"])

    patched = await auth_client.patch(f"/api/calendar/events/{event['id']}", json={"tag_id": foreign["id"]})
    assert patched.status_code == 422, patched.text
    created = await auth_client.post(
        "/api/calendar/events",
        json={
            "title": "Dentist",
            "starts_at": "2026-04-10T14:00:00+00:00",
            "ends_at": "2026-04-10T15:00:00+00:00",
            "timezone": "UTC",
            "dashboard_id": dashboard["id"],
            "tag_id": foreign["id"],
        },
    )
    assert created.status_code == 422, created.text


async def test_a_name_is_unique_on_its_dashboard_whatever_its_case(auth_client: AsyncClient) -> None:
    dashboard = await create_dashboard(auth_client)
    other = await create_dashboard(auth_client, name="Other")
    await _create_tag(auth_client, dashboard["id"], name="Bills")
    chores = await _create_tag(auth_client, dashboard["id"], name="Chores")

    again = await auth_client.post("/api/calendar/tags", json={"dashboard_id": dashboard["id"], "name": "bills", "color": "red"})
    assert again.status_code == 409, again.text
    renamed = await auth_client.patch(f"/api/calendar/tags/{chores['id']}", json={"name": "BILLS"})
    assert renamed.status_code == 409, renamed.text
    recased = await auth_client.patch(f"/api/calendar/tags/{chores['id']}", json={"name": "CHORES"})
    assert recased.status_code == 200, recased.text
    await _create_tag(auth_client, other["id"], name="Bills")


async def test_deleting_a_tag_leaves_its_events_untagged_in_the_trash_too(auth_client: AsyncClient) -> None:
    dashboard = await create_dashboard(auth_client)
    tag = await _create_tag(auth_client, dashboard["id"])
    live = await create_calendar_event(auth_client, dashboard["id"], tag_id=tag["id"])
    trashed = await create_calendar_event(auth_client, dashboard["id"], tag_id=tag["id"])
    assert (await auth_client.delete(f"/api/calendar/events/{trashed['id']}")).status_code == 204

    assert (await auth_client.delete(f"/api/calendar/tags/{tag['id']}")).status_code == 204

    assert (await auth_client.get(f"/api/calendar/events/{live['id']}")).json()["tag"] is None
    restored = await auth_client.post(f"/api/calendar/events/{trashed['id']}/restore")
    assert restored.status_code == 200, restored.text
    assert restored.json()["tag"] is None


async def test_viewers_read_tags_and_strangers_do_not(auth_client: AsyncClient, accounts: MemberFactory) -> None:
    dashboard = await create_dashboard(auth_client)
    tag = await _create_tag(auth_client, dashboard["id"])
    viewer = await accounts("viewer@example.com")
    await share_dashboard(auth_client, dashboard["id"], viewer, "viewer")
    stranger = await accounts("stranger@example.com")
    params = {"dashboard_id": dashboard["id"]}

    assert (await viewer.get("/api/calendar/tags", params=params)).json() == [tag]
    assert (await stranger.get("/api/calendar/tags", params=params)).status_code == 404
    for client, expected in ((viewer, 403), (stranger, 404)):
        body = {"dashboard_id": dashboard["id"], "name": "Mine", "color": "red"}
        assert (await client.post("/api/calendar/tags", json=body)).status_code == expected
        assert (await client.patch(f"/api/calendar/tags/{tag['id']}", json={"color": "red"})).status_code == expected
        assert (await client.delete(f"/api/calendar/tags/{tag['id']}")).status_code == expected


async def test_tag_writes_are_announced_under_their_dashboard(auth_client: AsyncClient, db_session: AsyncSession) -> None:
    dashboard = await create_dashboard(auth_client)
    headers = {"X-Client-Id": "tab-1"}
    body = {"dashboard_id": dashboard["id"], "name": "Bills", "color": "amber"}
    tag = (await auth_client.post("/api/calendar/tags", json=body, headers=headers)).json()
    await auth_client.patch(f"/api/calendar/tags/{tag['id']}", json={"color": "red"}, headers=headers)
    await auth_client.delete(f"/api/calendar/tags/{tag['id']}", headers=headers)

    rows = (await db_session.scalars(select(ActivityEvent).where(ActivityEvent.entity_type == "calendar_tag").order_by(ActivityEvent.event_id))).all()
    assert [row.event_type for row in rows] == ["calendar.tag.created", "calendar.tag.updated", "calendar.tag.deleted"]
    assert all(row.payload == {"dashboard_id": dashboard["id"], "origin_client_id": "tab-1", "name": "Bills"} for row in rows)


async def test_creating_past_the_cap_is_refused(auth_client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "quota_tags_per_dashboard", 1)
    dashboard = await create_dashboard(auth_client)
    await _create_tag(auth_client, dashboard["id"])

    resp = await auth_client.post("/api/calendar/tags", json={"dashboard_id": dashboard["id"], "name": "More", "color": "red"})
    assert resp.status_code == 422
    assert "limit of 1 tags" in resp.json()["detail"]


async def test_purging_a_dashboard_takes_its_tags(auth_client: AsyncClient, db_session: AsyncSession) -> None:
    dashboard = await create_dashboard(auth_client)
    tag = await _create_tag(auth_client, dashboard["id"])
    await create_calendar_event(auth_client, dashboard["id"], tag_id=tag["id"])

    assert (await auth_client.delete(f"/api/dashboards/{dashboard['id']}")).status_code == 204
    assert (await auth_client.delete(f"/api/dashboards/{dashboard['id']}/trash")).status_code == 204

    assert await db_session.scalar(select(func.count()).select_from(CalendarTag)) == 0

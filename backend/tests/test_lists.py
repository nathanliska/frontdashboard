import uuid

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import ActivityEvent, EventType
from tests.helpers import MemberFactory, create_dashboard, create_list, create_list_item, current_user, share_dashboard


async def test_private_list_is_only_visible_to_owner(auth_client: AsyncClient, accounts: MemberFactory) -> None:
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    resp = await auth_client.get("/api/lists", params={"dashboard_id": dashboard["id"]})
    assert resp.status_code == 200
    assert [item["id"] for item in resp.json()] == [lst["id"]]

    other = await accounts("other@example.com")
    resp = await other.get(f"/api/lists/{lst['id']}")
    assert resp.status_code == 404


async def test_shared_dashboard_editor_can_add_items(auth_client: AsyncClient, accounts: MemberFactory) -> None:
    """A user shared as editor on the dashboard can add items to lists."""
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])

    other = await accounts("editor@example.com")
    await share_dashboard(auth_client, dashboard["id"], other, "editor")

    # Other can see the list
    resp = await other.get("/api/lists", params={"dashboard_id": dashboard["id"]})
    assert resp.status_code == 200
    assert any(item["id"] == lst["id"] for item in resp.json())

    # Other can add items (editor access)
    item = await create_list_item(other, lst["id"], text="Eggs")
    assert item["text"] == "Eggs"

    # Other can check items
    checked = await other.patch(f"/api/lists/{lst['id']}/items/{item['id']}", json={"checked": True})
    assert checked.status_code == 200
    assert checked.json()["checked"] is True


async def test_shared_dashboard_viewer_cannot_mutate(auth_client: AsyncClient, accounts: MemberFactory) -> None:
    """A viewer on the dashboard can read lists but not edit them."""
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])

    other = await accounts("viewer@example.com")
    await share_dashboard(auth_client, dashboard["id"], other, "viewer")

    # Can read the list
    resp = await other.get(f"/api/lists/{lst['id']}")
    assert resp.status_code == 200

    # Cannot rename
    renamed = await other.patch(f"/api/lists/{lst['id']}", json={"name": "Nope"})
    assert renamed.status_code == 403


async def test_no_share_returns_404_for_other_user(auth_client: AsyncClient, accounts: MemberFactory) -> None:
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    other = await accounts("no-share@example.com")
    resp = await other.patch(f"/api/lists/{lst['id']}", json={"name": "Blocked"})
    assert resp.status_code == 404


async def test_dashboard_share_crud_endpoints(auth_client: AsyncClient, accounts: MemberFactory) -> None:
    """Dashboard share CRUD works for dashboards that own lists."""
    dashboard = await create_dashboard(auth_client)

    other = await accounts("share-crud@example.com")
    await share_dashboard(auth_client, dashboard["id"], other, "viewer")

    # The grant happens by invite now, so the share id comes from the owner's listing.
    resp = await auth_client.get(f"/api/dashboards/{dashboard['id']}/shares")
    assert resp.status_code == 200
    (share,) = resp.json()

    updated = await auth_client.patch(
        f"/api/dashboards/{dashboard['id']}/shares/{share['id']}",
        json={"role": "editor"},
    )
    assert updated.status_code == 200
    assert updated.json()["role"] == "editor"

    deleted = await auth_client.delete(f"/api/dashboards/{dashboard['id']}/shares/{share['id']}")
    assert deleted.status_code == 204


async def test_delete_list_works_for_dashboard_owner(auth_client: AsyncClient) -> None:
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])

    resp = await auth_client.delete(f"/api/lists/{lst['id']}")
    assert resp.status_code == 204

    # Confirm it's gone
    get_resp = await auth_client.get(f"/api/lists/{lst['id']}")
    assert get_resp.status_code == 404


async def test_deleted_list_sits_in_the_trash_and_restores(auth_client: AsyncClient) -> None:
    """Delete is a trash move: no archive-first gate, and it is reversible."""
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"], name="Recoverable")

    assert (await auth_client.delete(f"/api/lists/{lst['id']}")).status_code == 204
    assert (await auth_client.get(f"/api/lists/{lst['id']}")).status_code == 404

    trash = await auth_client.get("/api/lists/trash", params={"dashboard_id": dashboard["id"]})
    assert trash.status_code == 200
    assert [row["id"] for row in trash.json()] == [lst["id"]]
    assert trash.json()[0]["purge_at"] > trash.json()[0]["deleted_at"]

    restored = await auth_client.post(f"/api/lists/{lst['id']}/restore")
    assert restored.status_code == 200, restored.text
    assert restored.json()["name"] == "Recoverable"

    assert (await auth_client.get(f"/api/lists/{lst['id']}")).status_code == 200
    empty_trash = await auth_client.get("/api/lists/trash", params={"dashboard_id": dashboard["id"]})
    assert empty_trash.json() == []


async def test_list_shares_returns_dashboard_managed_response(auth_client: AsyncClient) -> None:
    """List share endpoints indicate permissions are managed on the dashboard."""
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])

    resp = await auth_client.get(f"/api/lists/{lst['id']}/shares")
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["direct_shares"] == []
    assert len(payload["inherited_dashboards"]) == 1
    assert payload["inherited_dashboards"][0]["dashboard_id"] == dashboard["id"]


async def test_list_share_writes_return_dashboard_managed_error(auth_client: AsyncClient) -> None:
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    share_id = uuid.uuid4()

    create_resp = await auth_client.post(f"/api/lists/{lst['id']}/shares")
    assert create_resp.status_code == 409
    assert create_resp.json()["detail"] == "List permissions are managed on the parent dashboard"

    update_resp = await auth_client.patch(f"/api/lists/{lst['id']}/shares/{share_id}")
    assert update_resp.status_code == 409
    assert update_resp.json()["detail"] == "List permissions are managed on the parent dashboard"

    delete_resp = await auth_client.delete(f"/api/lists/{lst['id']}/shares/{share_id}")
    assert delete_resp.status_code == 409
    assert delete_resp.json()["detail"] == "List permissions are managed on the parent dashboard"


async def test_empty_item_patch_is_rejected(auth_client: AsyncClient) -> None:
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    item = await create_list_item(auth_client, lst["id"])

    resp = await auth_client.patch(f"/api/lists/{lst['id']}/items/{item['id']}", json={})
    assert resp.status_code == 422


async def test_empty_or_unknown_list_patch_is_rejected(auth_client: AsyncClient) -> None:
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])

    empty = await auth_client.patch(f"/api/lists/{lst['id']}", json={})
    unknown = await auth_client.patch(f"/api/lists/{lst['id']}", json={"unknown": True})
    null_name = await auth_client.patch(f"/api/lists/{lst['id']}", json={"name": None})

    assert empty.status_code == 422
    assert unknown.status_code == 422
    assert null_name.status_code == 422


async def test_viewer_empty_item_patch_is_rejected_not_written(auth_client: AsyncClient, accounts: MemberFactory) -> None:
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    item = await create_list_item(auth_client, lst["id"])

    other = await accounts("viewer-empty@example.com")
    await share_dashboard(auth_client, dashboard["id"], other, "viewer")

    empty = await other.patch(f"/api/lists/{lst['id']}/items/{item['id']}", json={})
    assert empty.status_code == 422

    real = await other.patch(f"/api/lists/{lst['id']}/items/{item['id']}", json={"checked": True})
    assert real.status_code == 403


async def test_item_update_event_payload_carries_new_values(
    auth_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Observers must be able to apply the change without refetching the list."""
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    item = await create_list_item(auth_client, lst["id"], text="original")

    resp = await auth_client.patch(
        f"/api/lists/{lst['id']}/items/{item['id']}",
        json={"checked": True},
    )
    assert resp.status_code == 200

    result = await db_session.execute(select(ActivityEvent).order_by(ActivityEvent.event_id.desc()).limit(1))
    event = result.scalar_one()
    assert event.event_type == EventType.list_item_checked
    assert event.payload["fields"] == ["checked"]
    assert event.payload["values"] == {"checked": True}


async def test_item_update_event_values_are_json_safe(
    auth_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """due_date/priority serialise to the same shapes the API returns."""
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    item = await create_list_item(auth_client, lst["id"], text="original")

    resp = await auth_client.patch(
        f"/api/lists/{lst['id']}/items/{item['id']}",
        json={"text": "renamed", "due_date": "2026-08-01", "priority": "high"},
    )
    assert resp.status_code == 200

    result = await db_session.execute(select(ActivityEvent).order_by(ActivityEvent.event_id.desc()).limit(1))
    event = result.scalar_one()
    assert event.event_type == EventType.list_item_updated
    assert event.payload["values"] == {
        "text": "renamed",
        "due_date": "2026-08-01",
        "priority": "high",
    }
    # Only the submitted fields are echoed.
    assert set(event.payload["values"]) == set(event.payload["fields"])


async def test_an_item_is_assigned_only_to_someone_on_the_dashboard(auth_client: AsyncClient, accounts: MemberFactory) -> None:
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    item = await create_list_item(auth_client, lst["id"])
    member = await accounts("member@example.com")
    stranger = await accounts("stranger@example.com")
    await share_dashboard(auth_client, dashboard["id"], member, "viewer")
    member_id = (await current_user(member))["id"]
    stranger_id = (await current_user(stranger))["id"]
    url = f"/api/lists/{lst['id']}/items"

    for outsider in (stranger_id, str(uuid.uuid4())):
        assert (await auth_client.patch(f"{url}/{item['id']}", json={"assigned_to": outsider})).status_code == 422
        assert (await auth_client.post(url, json={"text": "Eggs", "assigned_to": outsider})).status_code == 422

    for assignee in (member_id, dashboard["user_id"]):
        resp = await auth_client.patch(f"{url}/{item['id']}", json={"assigned_to": assignee})
        assert resp.status_code == 200, resp.text
        assert resp.json()["assignee"]["user_id"] == assignee
    assert (await member.patch(f"{url}/{item['id']}", json={"assigned_to": member_id})).status_code == 403


async def test_an_assignee_who_left_keeps_their_items_until_changed(auth_client: AsyncClient, accounts: MemberFactory) -> None:
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    item = await create_list_item(auth_client, lst["id"])
    member = await accounts("leaver@example.com")
    await share_dashboard(auth_client, dashboard["id"], member)
    me = await current_user(member)
    named = {"user_id": me["id"], "display_name": me["display_name"]}
    url = f"/api/lists/{lst['id']}/items/{item['id']}"
    assert (await auth_client.patch(url, json={"assigned_to": me["id"]})).status_code == 200
    assert (await member.delete(f"/api/dashboards/{dashboard['id']}/membership")).status_code == 204

    kept = await auth_client.patch(url, json={"text": "Renamed", "assigned_to": me["id"]})
    assert kept.status_code == 200, kept.text
    (detail,) = (await auth_client.get("/api/lists/details", params={"dashboard_id": dashboard["id"]})).json()
    assert detail["items"][0]["assignee"] == named
    assert (await auth_client.get(f"/api/lists/{lst['id']}")).json()["items"][0]["assignee"] == named

    cleared = await auth_client.patch(url, json={"assigned_to": None})
    assert cleared.json()["assignee"] is None
    assert (await auth_client.patch(url, json={"assigned_to": me["id"]})).status_code == 422


async def test_assigning_keeps_the_name_out_of_the_activity_log(auth_client: AsyncClient, db_session: AsyncSession) -> None:
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    url = f"/api/lists/{lst['id']}/items"
    owner = dashboard["user_id"]
    created = await auth_client.post(url, json={"text": "Eggs", "assigned_to": owner})
    assert created.status_code == 201, created.text
    assert (await auth_client.patch(f"{url}/{created.json()['id']}", json={"assigned_to": None})).status_code == 200

    result = await db_session.execute(select(ActivityEvent.payload).order_by(ActivityEvent.event_id.desc()).limit(2))
    for payload in result.scalars().all():
        # Absent rather than partial: a client given neither reads the list again.
        assert "item" not in payload
        assert "values" not in payload


async def test_list_details_returns_every_list_with_items_in_one_request(auth_client: AsyncClient) -> None:
    """The agenda's batch endpoint: all lists on the dashboard, items included."""
    dashboard = await create_dashboard(auth_client)
    groceries = await create_list(auth_client, dashboard["id"], name="Groceries")
    chores = await create_list(auth_client, dashboard["id"], name="Chores")
    await create_list_item(auth_client, groceries["id"], text="Milk")
    await create_list_item(auth_client, groceries["id"], text="Bread")
    kept = await create_list_item(auth_client, chores["id"], text="Vacuum")

    # Soft-deleted rows must vanish from the batch exactly as they do from the per-list route.
    doomed_item = await create_list_item(auth_client, chores["id"], text="Doomed")
    assert (await auth_client.delete(f"/api/lists/{chores['id']}/items/{doomed_item['id']}")).status_code == 204
    doomed_list = await create_list(auth_client, dashboard["id"], name="Doomed List")
    assert (await auth_client.delete(f"/api/lists/{doomed_list['id']}")).status_code == 204

    resp = await auth_client.get("/api/lists/details", params={"dashboard_id": dashboard["id"]})
    assert resp.status_code == 200
    details = resp.json()

    by_name = {d["name"]: d for d in details}
    assert set(by_name) == {"Groceries", "Chores"}
    assert [i["text"] for i in by_name["Groceries"]["items"]] == ["Milk", "Bread"]
    assert [i["text"] for i in by_name["Chores"]["items"]] == ["Vacuum"]
    assert by_name["Chores"]["item_count"] == 1
    assert kept["id"] in {i["id"] for i in by_name["Chores"]["items"]}


async def test_list_details_requires_dashboard_access(auth_client: AsyncClient, accounts: MemberFactory) -> None:
    dashboard = await create_dashboard(auth_client)
    await create_list(auth_client, dashboard["id"])
    stranger = await accounts("details-stranger@example.com")
    resp = await stranger.get("/api/lists/details", params={"dashboard_id": dashboard["id"]})
    assert resp.status_code == 404


async def test_list_details_hides_trashed_dashboard_content(auth_client: AsyncClient) -> None:
    """A trashed dashboard hides its children here exactly as on the per-list routes."""
    dashboard = await create_dashboard(auth_client)
    await create_list(auth_client, dashboard["id"])
    assert (await auth_client.delete(f"/api/dashboards/{dashboard['id']}")).status_code == 204

    resp = await auth_client.get("/api/lists/details", params={"dashboard_id": dashboard["id"]})
    assert resp.status_code == 404


async def test_list_trash_excludes_lists_whose_dashboard_is_trashed(auth_client: AsyncClient) -> None:
    """A list only reachable through a trashed dashboard is not separately restorable."""
    dashboard = await create_dashboard(auth_client)
    lst = await create_list(auth_client, dashboard["id"])
    assert (await auth_client.delete(f"/api/lists/{lst['id']}")).status_code == 204
    assert (await auth_client.delete(f"/api/dashboards/{dashboard['id']}")).status_code == 204

    # The dashboard is gone from the access door, so its trash scope is gone with it.
    trash = await auth_client.get("/api/lists/trash", params={"dashboard_id": dashboard["id"]})
    assert trash.status_code == 404

    assert (await auth_client.post(f"/api/lists/{lst['id']}/restore")).status_code == 404

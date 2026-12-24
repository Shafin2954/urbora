"""What an anonymous visitor on the internet can and cannot do to the hosted backend."""

import hashlib
import hmac
import json

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.api.main import app, static_target
from backend.channels import flows, sms
from backend.market import inputs
from backend.memory import store

FARMER = "01812345678"
JSON = {"content-type": "application/json"}


class LiveSms:
    """A provider that would text real phones."""

    name, mode = "smsgate", "live"

    def send(self, local, text):
        return sms.SendResult(self.name, "queued")


@pytest.fixture(autouse=True)
def _isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "_DB_PATH", tmp_path / "public.db")
    monkeypatch.setenv("CHANNEL_ID_SALT", "test-salt")
    for var in ("SMS_PROVIDER", "CHANNEL_EMULATOR_ENABLED", "CHANNEL_MONITOR_PUBLIC", "SMSGATE_SIGNING_KEY",
                "BRIDGE_TOKEN", "BDAPPS_MODE", "MARKET_SEED_DEMO"):
        monkeypatch.delenv(var, raising=False)
    yield
    sms.set_provider(None)


@pytest.fixture()
def client():
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture()
def answered(monkeypatch):
    calls = []

    async def fake(msisdn, text, provider_name, ref=None):
        calls.append(msisdn)

    monkeypatch.setattr(flows, "handle_inbound_sms", fake)
    return calls


# --- farmers' conversations ---------------------------------------------------


def _one_conversation():
    store.save_channel_turn("sms-abc-20261224", "ph-abc", "sms", "***678", "আমার ধানে রোগ", "উত্তর", [])


def test_conversations_are_private_once_real_sms_is_on(client, monkeypatch):
    _one_conversation()
    assert client.get("/api/channels/sessions").json()["sessions"]  # simulator: the public demo page works
    sms.set_provider(LiveSms())
    assert client.get("/api/channels/sessions").status_code == 404
    assert client.get("/api/channels/sessions/sms-abc-20261224").status_code == 404
    monkeypatch.setenv("BRIDGE_TOKEN", "t0ken")
    assert client.get("/api/channels/sessions", headers={"X-Bridge-Token": "wrong"}).status_code == 404
    assert client.get("/api/channels/sessions", headers={"X-Bridge-Token": "t0ken"}).status_code == 200


def test_a_supervised_demo_can_open_the_monitor_on_purpose(client, monkeypatch):
    sms.set_provider(LiveSms())
    monkeypatch.setenv("CHANNEL_MONITOR_PUBLIC", "true")
    assert client.get("/api/channels/sessions").status_code == 200


@pytest.mark.parametrize("ids", [
    {"farm_id": "ph-71a0fcad5d1a583b4cbab35b", "session_id": "g-x"},
    {"farm_id": "gf-x", "session_id": "sms-71a0fcad5d1a583b4cbab35b-20261224"},
    {"farm_id": "gf-x", "session_id": "voice-71a0fcad5d1a583b4cbab35b-1"},
])
def test_web_chat_cannot_open_a_phone_farmers_memory(client, ids):
    assert client.post("/api/chat", json={**ids, "message": "আমার জমি কত?"}).status_code == 403


def test_web_chat_refuses_an_enormous_message(client):
    r = client.post("/api/chat", json={"session_id": "g-x", "message": "ক" * 4001})
    assert r.status_code == 422


# --- forged incoming SMS -------------------------------------------------------


def _event(**payload):
    return json.dumps({"event": "sms:received", "id": "e1", "payload": payload}).encode()


def test_forged_webhooks_cannot_make_the_sim_text_a_stranger(client, answered):
    sms.set_provider(LiveSms())
    raw = _event(messageId="m1", message="hi", sender=FARMER)
    assert client.post("/api/channels/sms/smsgate", content=raw).status_code == 401
    r = client.post("/api/channels/sms/bdapps", json={"sourceAddress": f"tel:88{FARMER}", "message": "hi"})
    assert r.status_code == 404
    r = client.post("/api/channels/ussd/bdapps", json={
        "sourceAddress": f"tel:88{FARMER}", "sessionId": "1", "ussdOperation": "mo-init", "message": "*1#"})
    assert r.status_code == 404
    assert answered == []


def test_the_phone_on_this_laptop_still_works_unsigned(answered):
    sms.set_provider(LiveSms())
    raw = _event(messageId="m1", message="hi", sender=FARMER)
    laptop = TestClient(app, client=("127.0.0.1", 5000))
    tunnelled = laptop.post("/api/channels/sms/smsgate", content=raw, headers={"X-Forwarded-For": "203.0.113.9"})
    assert tunnelled.status_code == 401 and answered == []
    assert laptop.post("/api/channels/sms/smsgate", content=raw).status_code == 200
    assert answered == [FARMER]


def test_a_signed_webhook_works_from_anywhere(client, answered, monkeypatch):
    import time
    sms.set_provider(LiveSms())
    monkeypatch.setenv("SMSGATE_SIGNING_KEY", "k")
    raw, ts = _event(messageId="m1", message="hi", sender=FARMER), str(int(time.time()))
    sig = hmac.new(b"k", raw + ts.encode(), hashlib.sha256).hexdigest()
    r = client.post("/api/channels/sms/smsgate", content=raw, headers={"X-Timestamp": ts, "X-Signature": sig})
    assert r.status_code == 200 and answered == [FARMER]


def test_smsgate_webhook_that_is_not_an_event_is_a_400(client):
    assert client.post("/api/channels/sms/smsgate", content=b"[]").status_code == 400


# --- marketplace input -----------------------------------------------------------


def _dealer(client):
    reg = client.post("/api/market/dealers", json={"name": "Shop", "district": "Rajshahi", "msisdn": "01712345678"})
    return {"X-Dealer-Token": reg.json()["token"], **JSON}


@pytest.mark.parametrize("price", ["Infinity", "NaN", "1e300", "-5", "0"])
def test_one_dealers_nonsense_price_cannot_break_everyones_search(client, price):
    body = ('{"generic":"urea","brand_name":"u","pack_size":50,"pack_unit":"kg","price_bdt":%s,"stock_packs":5}' % price)
    assert client.put("/api/market/dealer/products", headers=_dealer(client), content=body).status_code == 422
    assert client.get("/api/market/inputs", params={"product": "urea", "district": "Rajshahi"}).status_code == 200


@pytest.mark.parametrize("packs", [0, -3])
def test_an_order_for_no_packs_is_refused_not_a_crash(client, packs):
    headers = _dealer(client)
    pid = client.put("/api/market/dealer/products", headers=headers, json={
        "generic": "urea", "brand_name": "u", "pack_size": 50, "pack_unit": "kg", "price_bdt": 1350,
        "stock_packs": 5}).json()["product_id"]
    r = client.post("/api/market/orders", json={"msisdn": FARMER, "product_id": pid, "packs": packs})
    assert r.status_code == 422
    assert inputs.db.row("SELECT stock_packs FROM products WHERE product_id = ?", (pid,))["stock_packs"] == 5


@pytest.mark.parametrize("qty", ["Infinity", "NaN", "-1"])
def test_a_listing_needs_a_real_quantity(client, qty):
    body = '{"msisdn":"%s","crop":"potato","qty_kg":%s,"district":"Rajshahi"}' % (FARMER, qty)
    assert client.post("/api/market/listings", content=body, headers=JSON).status_code == 422


# --- hosting: files, unknown API paths, the demo shops -----------------------------


@pytest.fixture()
def dist(tmp_path):
    d = tmp_path / "dist"
    (d / "img").mkdir(parents=True)
    (d / "index.html").write_text("site")
    (d / "img" / "hero.webp").write_text("photo")
    (tmp_path / "secret.txt").write_text("no")
    return d


def test_photos_are_served_and_pages_fall_back_to_the_site(dist):
    assert static_target(dist, "img/hero.webp").read_text() == "photo"
    for page in ("", "market", "img", "img/missing.webp"):
        assert static_target(dist, page).read_text() == "site"


@pytest.mark.parametrize("path", ["../secret.txt", "img/../../secret.txt", "..\\secret.txt"])
def test_files_outside_the_site_are_never_served(dist, path):
    assert static_target(dist, path).read_text() == "site"


@pytest.mark.parametrize("path", ["api", "api/triage/options", "api/nope"])
def test_an_unknown_api_path_is_a_404_not_the_website(dist, path):
    with pytest.raises(HTTPException) as err:
        static_target(dist, path)
    assert err.value.status_code == 404


def test_hosted_server_starts_with_the_labelled_demo_shops(monkeypatch):
    find = {"product": "urea", "district": "Rajshahi"}
    with TestClient(app) as c:
        assert c.get("/api/market/inputs", params=find).json()["offers"] == []
    monkeypatch.setenv("MARKET_SEED_DEMO", "true")
    for _ in range(2):  # a restart on the same disk must not double them
        with TestClient(app) as c:
            offers = c.get("/api/market/inputs", params=find).json()["offers"]
    assert len(offers) == 3 and all(o["is_demo"] for o in offers)
    assert len(inputs.db.rows("SELECT 1 FROM dealers")) == 5


def test_agent_failure_does_not_show_provider_details(monkeypatch, client):
    async def broken(**_):
        raise RuntimeError("Incorrect API key provided: sk-abc***xyz")
        yield

    monkeypatch.setattr("backend.api.chat._load_agent", lambda: broken)
    body = client.post("/api/chat", json={"session_id": "g-x", "message": "hi"}).text
    assert "RuntimeError" in body and "sk-abc" not in body

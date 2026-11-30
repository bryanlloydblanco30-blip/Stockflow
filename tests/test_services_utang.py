"""
tests/test_services_utang.py
Unit tests for UtangService (customer credit ledger & payments).
"""

import sqlite3
from datetime import date

import pytest

from backend.db.schema import init_schema
from backend.services.utang_service import UtangService


def _make_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    conn.execute("PRAGMA foreign_keys = ON;")
    init_schema(conn)
    return conn


def test_create_and_list_utang():
    conn = _make_conn()
    svc = UtangService(conn)

    rec = svc.add_utang(
        customer_name="Aling Nena",
        amount=250.50,
        phone="09171234567",
        note="2kg rice + sardines",
        due_date="2026-12-05",
        today=date(2026, 11, 29),
    )
    assert rec.id > 0
    assert rec.customer_name == "Aling Nena"
    assert rec.amount_total == pytest.approx(250.50)
    assert rec.amount_paid == pytest.approx(0.0)
    assert rec.balance == pytest.approx(250.50)
    assert rec.status == "UNPAID"

    records = svc.list_utang()
    assert len(records) == 1
    assert records[0].id == rec.id


def test_create_utang_validation():
    conn = _make_conn()
    svc = UtangService(conn)

    with pytest.raises(ValueError):
        svc.add_utang(customer_name="   ", amount=100.0)

    with pytest.raises(ValueError):
        svc.add_utang(customer_name="Juan", amount=0.0)

    with pytest.raises(ValueError):
        svc.add_utang(customer_name="Juan", amount=-50.0)


def test_partial_and_full_payment_and_overpayment_guard():
    conn = _make_conn()
    svc = UtangService(conn)

    rec = svc.add_utang(
        customer_name="Mang Jose",
        amount=500.0,
        today=date(2026, 11, 29),
    )

    # Partial payment
    updated = svc.record_payment(rec.id, 200.0, note="Partial cash", today=date(2026, 11, 29))
    assert updated.amount_paid == pytest.approx(200.0)
    assert updated.balance == pytest.approx(300.0)
    assert updated.status == "PARTIAL"

    # Overpayment rejected
    with pytest.raises(ValueError):
        svc.record_payment(rec.id, 350.0, today=date(2026, 11, 29))

    # Non-positive payment rejected
    with pytest.raises(ValueError):
        svc.record_payment(rec.id, 0.0, today=date(2026, 11, 29))

    # Full settlement
    settled = svc.record_payment(rec.id, 300.0, note="Settled", today=date(2026, 11, 29))
    assert settled.amount_paid == pytest.approx(500.0)
    assert settled.balance == pytest.approx(0.0)
    assert settled.status == "PAID"

    # Payment on already paid record rejected
    with pytest.raises(ValueError):
        svc.record_payment(rec.id, 10.0, today=date(2026, 11, 29))

    payments = svc.get_payments(rec.id)
    assert len(payments) == 2
    assert payments[0].amount == pytest.approx(200.0)
    assert payments[1].amount == pytest.approx(300.0)


def test_search_filter_summary_and_delete():
    conn = _make_conn()
    svc = UtangService(conn)

    r1 = svc.add_utang("Maria Clara", 300.0, today=date(2026, 11, 28))
    r2 = svc.add_utang("Pedro Penduko", 150.0, today=date(2026, 11, 29))
    svc.record_payment(r1.id, 100.0, today=date(2026, 11, 29))
    svc.record_payment(r2.id, 150.0, today=date(2026, 11, 29))

    summary = svc.get_summary(today=date(2026, 11, 29))
    assert summary.total_unpaid == pytest.approx(200.0)
    assert summary.active_count == 1
    assert summary.collected_today == pytest.approx(250.0)

    assert len(svc.list_utang(query="maria")) == 1
    assert len(svc.list_utang(status="OPEN")) == 1
    assert len(svc.list_utang(status="PAID")) == 1

    svc.delete_utang(r2.id)
    assert len(svc.list_utang()) == 1

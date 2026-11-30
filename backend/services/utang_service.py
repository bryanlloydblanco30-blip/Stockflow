"""
backend/services/utang_service.py
Customer credit (Utang) ledger service with partial/full payments and SQLite persistence.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import date, datetime
from typing import List, Optional


@dataclass
class UtangRecord:
    """Represents a customer credit (Utang) entry."""

    id: int
    customer_name: str
    phone: str
    note: str
    amount_total: float
    amount_paid: float
    balance: float
    created_date: str
    due_date: Optional[str]
    status: str  # UNPAID | PARTIAL | PAID
    transaction_id: Optional[int]
    location_id: int


@dataclass
class UtangPayment:
    """Represents a payment applied toward an Utang record."""

    id: int
    utang_id: int
    amount: float
    paid_at: str
    note: str


@dataclass
class UtangSummary:
    """Aggregate KPIs for the Utang tab."""

    total_unpaid: float
    active_count: int
    collected_today: float


class UtangService:
    """Manages customer Utang records and payment history."""

    def __init__(self, conn: sqlite3.Connection, location_id: int = 1):
        self.conn = conn
        self.location_id = location_id

    @staticmethod
    def _row_to_record(row: tuple) -> UtangRecord:
        amount_total = round(float(row[4]), 2)
        amount_paid = round(float(row[5]), 2)
        balance = round(max(0.0, amount_total - amount_paid), 2)
        return UtangRecord(
            id=int(row[0]),
            customer_name=str(row[1]),
            phone=str(row[2] or ""),
            note=str(row[3] or ""),
            amount_total=amount_total,
            amount_paid=amount_paid,
            balance=balance,
            created_date=str(row[6]),
            due_date=str(row[7]) if row[7] else None,
            status=str(row[8]),
            transaction_id=int(row[9]) if row[9] is not None else None,
            location_id=int(row[10]),
        )

    def get_by_id(self, utang_id: int) -> UtangRecord:
        cur = self.conn.cursor()
        cur.execute(
            """
            SELECT id, customer_name, phone, note, amount_total, amount_paid,
                   created_date, due_date, status, transaction_id, location_id
            FROM utang_records
            WHERE id = ?
            """,
            (utang_id,),
        )
        row = cur.fetchone()
        if row is None:
            raise ValueError(f"Utang record {utang_id} not found.")
        return self._row_to_record(row)

    def add_utang(
        self,
        customer_name: str,
        amount: float,
        phone: str = "",
        note: str = "",
        due_date: Optional[str] = None,
        transaction_id: Optional[int] = None,
        today: Optional[date] = None,
    ) -> UtangRecord:
        clean_name = (customer_name or "").strip()
        if not clean_name:
            raise ValueError("Customer name is required.")
        total = round(float(amount), 2)
        if total <= 0:
            raise ValueError("Utang amount must be greater than zero.")

        created_str = (today or date.today()).isoformat()
        clean_due = due_date.strip() if isinstance(due_date, str) and due_date.strip() else None

        with self.conn:
            cur = self.conn.cursor()
            cur.execute(
                """
                INSERT INTO utang_records (
                    customer_name, phone, note, amount_total, amount_paid,
                    created_date, due_date, status, transaction_id, location_id
                )
                VALUES (?, ?, ?, ?, 0.0, ?, ?, 'UNPAID', ?, ?)
                """,
                (
                    clean_name,
                    (phone or "").strip(),
                    (note or "").strip(),
                    total,
                    created_str,
                    clean_due,
                    transaction_id,
                    self.location_id,
                ),
            )
            new_id = cur.lastrowid

        return self.get_by_id(int(new_id))

    def record_payment(
        self,
        utang_id: int,
        amount: float,
        note: str = "",
        today: Optional[date] = None,
    ) -> UtangRecord:
        rec = self.get_by_id(utang_id)
        if rec.status == "PAID" or rec.balance <= 0:
            raise ValueError("This utang is already fully paid.")

        pay = round(float(amount), 2)
        if pay <= 0:
            raise ValueError("Payment amount must be greater than zero.")
        if pay > rec.balance + 0.009:
            raise ValueError(
                f"Payment (PHP {pay:,.2f}) exceeds remaining balance (PHP {rec.balance:,.2f})."
            )

        new_paid = round(min(rec.amount_total, rec.amount_paid + pay), 2)
        remaining = round(rec.amount_total - new_paid, 2)
        new_status = "PAID" if remaining <= 0.009 else "PARTIAL"
        if new_status == "PAID":
            new_paid = rec.amount_total

        paid_at = (
            datetime.combine(today, datetime.now().time()).isoformat(timespec="seconds")
            if today is not None
            else datetime.now().isoformat(timespec="seconds")
        )

        with self.conn:
            self.conn.execute(
                """
                UPDATE utang_records
                SET amount_paid = ?, status = ?
                WHERE id = ?
                """,
                (new_paid, new_status, utang_id),
            )
            self.conn.execute(
                """
                INSERT INTO utang_payments (utang_id, amount, paid_at, note)
                VALUES (?, ?, ?, ?)
                """,
                (utang_id, pay, paid_at, (note or "").strip()),
            )

        return self.get_by_id(utang_id)

    def get_payments(self, utang_id: int) -> List[UtangPayment]:
        cur = self.conn.cursor()
        cur.execute(
            """
            SELECT id, utang_id, amount, paid_at, note
            FROM utang_payments
            WHERE utang_id = ?
            ORDER BY id ASC
            """,
            (utang_id,),
        )
        rows = cur.fetchall()
        payments: List[UtangPayment] = []
        for row in rows:
            payments.append(
                UtangPayment(
                    id=int(row[0]),
                    utang_id=int(row[1]),
                    amount=round(float(row[2]), 2),
                    paid_at=str(row[3]),
                    note=str(row[4] or ""),
                )
            )
        return payments

    def list_utang(self, query: str = "", status: str = "ALL") -> List[UtangRecord]:
        cur = self.conn.cursor()
        cur.execute(
            """
            SELECT id, customer_name, phone, note, amount_total, amount_paid,
                   created_date, due_date, status, transaction_id, location_id
            FROM utang_records
            ORDER BY CASE WHEN status = 'PAID' THEN 1 ELSE 0 END ASC, id DESC
            """
        )
        rows = cur.fetchall()
        q = (query or "").strip().lower()
        status_filter = (status or "ALL").strip().upper()

        results: List[UtangRecord] = []
        for row in rows:
            rec = self._row_to_record(row)
            if status_filter == "OPEN" and rec.status == "PAID":
                continue
            if status_filter in ("UNPAID", "PARTIAL", "PAID") and rec.status != status_filter:
                continue
            if q:
                haystack = f"{rec.customer_name} {rec.phone} {rec.note}".lower()
                if q not in haystack:
                    continue
            results.append(rec)
        return results

    def get_summary(self, today: Optional[date] = None) -> UtangSummary:
        today_str = (today or date.today()).isoformat()
        cur = self.conn.cursor()
        cur.execute(
            """
            SELECT amount_total, amount_paid, status
            FROM utang_records
            """
        )
        total_unpaid = 0.0
        active_count = 0
        for row in cur.fetchall():
            if str(row[2]) != "PAID":
                bal = max(0.0, float(row[0]) - float(row[1]))
                total_unpaid += bal
                active_count += 1

        cur.execute(
            """
            SELECT COALESCE(SUM(amount), 0.0)
            FROM utang_payments
            WHERE substr(paid_at, 1, 10) = ?
            """,
            (today_str,),
        )
        collected_row = cur.fetchone()
        collected_today = float(collected_row[0]) if collected_row else 0.0

        return UtangSummary(
            total_unpaid=round(total_unpaid, 2),
            active_count=active_count,
            collected_today=round(collected_today, 2),
        )

    def delete_utang(self, utang_id: int) -> None:
        self.get_by_id(utang_id)
        with self.conn:
            self.conn.execute("DELETE FROM utang_payments WHERE utang_id = ?", (utang_id,))
            self.conn.execute("DELETE FROM utang_records WHERE id = ?", (utang_id,))

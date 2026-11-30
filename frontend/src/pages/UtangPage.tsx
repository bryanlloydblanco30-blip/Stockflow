import { useCallback, useEffect, useState } from "react";
import Shell from "../components/Shell";
import type { Navigate } from "../types";
import {
  api,
  formatDate,
  formatPHP,
  type UtangPaymentDTO,
  type UtangRecordDTO,
  type UtangSummaryDTO,
} from "../api";

function statusBadgeInfo(status: string): { cls: string; label: string } {
  if (status === "PAID") return { cls: "green", label: "✓ Paid" };
  if (status === "PARTIAL") return { cls: "amber", label: "◐ Partial" };
  return { cls: "red", label: "● Unpaid" };
}

export default function UtangPage({ navigate }: { navigate: Navigate }) {
  const [records, setRecords] = useState<UtangRecordDTO[]>([]);
  const [summary, setSummary] = useState<UtangSummaryDTO>({
    total_unpaid: 0,
    active_count: 0,
    collected_today: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OPEN" | "PAID">("OPEN");

  // Add Utang Modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Payment Modal
  const [payTarget, setPayTarget] = useState<UtangRecordDTO | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");

  // Payment History Modal
  const [historyTarget, setHistoryTarget] = useState<UtangRecordDTO | null>(null);
  const [payments, setPayments] = useState<UtangPaymentDTO[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getUtang(query, statusFilter);
      setRecords(data.records);
      setSummary(data.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Utang records.");
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const showBanner = (msg: string) => {
    setBanner(msg);
    setTimeout(() => setBanner(null), 3500);
  };

  const handleAddUtang = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const created = await api.addUtang({
        customer_name: customerName,
        amount: parseFloat(amount),
        phone,
        due_date: dueDate || null,
        note,
      });
      setIsAddOpen(false);
      setCustomerName("");
      setAmount("");
      setPhone("");
      setDueDate("");
      setNote("");
      showBanner(`Recorded utang for ${created.customer_name} (${formatPHP(created.amount_total)}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save utang record.");
    } finally {
      setSaving(false);
    }
  };

  const openPayModal = (rec: UtangRecordDTO) => {
    setPayTarget(rec);
    setPayAmount(rec.balance.toFixed(2));
    setPayNote("");
    setError(null);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget || saving) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.payUtang(payTarget.id, {
        amount: parseFloat(payAmount),
        note: payNote,
      });
      setPayTarget(null);
      showBanner(
        updated.status === "PAID"
          ? `${updated.customer_name}'s utang is now fully paid!`
          : `Payment recorded for ${updated.customer_name}. Remaining: ${formatPHP(updated.balance)}.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record payment.");
    } finally {
      setSaving(false);
    }
  };

  const openHistoryModal = async (rec: UtangRecordDTO) => {
    setHistoryTarget(rec);
    setLoadingPayments(true);
    try {
      const res = await api.getUtangPayments(rec.id);
      setPayments(res.payments);
    } catch {
      setPayments([]);
    } finally {
      setLoadingPayments(false);
    }
  };

  const handleDelete = async (rec: UtangRecordDTO) => {
    setError(null);
    try {
      await api.deleteUtang(rec.id);
      showBanner(`Removed utang record for ${rec.customer_name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete utang record.");
    }
  };

  return (
    <>
      <Shell
        active="utang"
        page="utang"
        title="Utang"
        subtitle="Track customer store credit, partial payments, and settled balances"
        navigate={navigate}
        action={
          <button className="primary blue" onClick={() => setIsAddOpen(true)}>
            + Add Utang
          </button>
        }
      >
        <section className="stat-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
          <div className="stat peach">
            <span>Total Unpaid Balance</span>
            <strong style={{ color: "#991b1b" }}>{formatPHP(summary.total_unpaid)}</strong>
          </div>
          <div className="stat yellow">
            <span>Open Accounts</span>
            <strong>{summary.active_count}</strong>
          </div>
          <div className="stat green">
            <span>Collected Today</span>
            <strong>{formatPHP(summary.collected_today)}</strong>
          </div>
        </section>

        {banner && (
          <div
            style={{
              background: "#e5efdb",
              color: "#245c45",
              padding: "12px 18px",
              borderRadius: "16px",
              fontWeight: 600,
              marginBottom: "14px",
            }}
          >
            ✓ {banner}
          </div>
        )}

        {error && (
          <div
            style={{
              background: "#fee2e2",
              color: "#991b1b",
              padding: "12px 18px",
              borderRadius: "16px",
              fontWeight: 600,
              marginBottom: "14px",
            }}
          >
            ✗ {error}
          </div>
        )}

        <div
          className="filter-row"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "12px",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "16px",
          }}
        >
          <input
            type="search"
            className="search-input"
            placeholder="Search customer name, phone, or note..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: "1 1 260px", maxWidth: "420px" }}
          />
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {(
              [
                { id: "OPEN", label: "Unpaid & Partial" },
                { id: "PAID", label: "Paid" },
                { id: "ALL", label: "All" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                className={statusFilter === tab.id ? "blue-pill" : ""}
                onClick={() => setStatusFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <section className="panel table-panel">
          <div className="table-scroll">
            {loading ? (
              <p style={{ color: "#69756b", padding: "24px" }}>Loading utang records…</p>
            ) : records.length === 0 ? (
              <div style={{ textAlign: "center", padding: "36px 16px", color: "#69756b" }}>
                <p style={{ fontSize: "16px", fontWeight: 600, marginBottom: "6px" }}>
                  No utang records found
                </p>
                <p style={{ fontSize: "14px" }}>
                  Click <strong>+ Add Utang</strong> to record customer credit.
                </p>
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Total</th>
                    <th>Paid</th>
                    <th>Balance</th>
                    <th>Date / Due</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((rec) => {
                    const badge = statusBadgeInfo(rec.status);
                    return (
                      <tr key={rec.id}>
                        <td>
                          <strong>{rec.customer_name}</strong>
                          {rec.phone && (
                            <div style={{ fontSize: "12px", color: "#69756b" }}>{rec.phone}</div>
                          )}
                          {rec.note && (
                            <div style={{ fontSize: "12px", color: "#475569", marginTop: "2px" }}>
                              {rec.note}
                            </div>
                          )}
                        </td>
                        <td>{formatPHP(rec.amount_total)}</td>
                        <td style={{ color: "#176438" }}>{formatPHP(rec.amount_paid)}</td>
                        <td>
                          <strong>{formatPHP(rec.balance)}</strong>
                        </td>
                        <td>
                          <div>{formatDate(rec.created_date)}</div>
                          {rec.due_date && (
                            <div style={{ fontSize: "12px", color: "#92400e" }}>
                              Due: {formatDate(rec.due_date)}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className={`badge ${badge.cls}`}>{badge.label}</span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div
                            style={{
                              display: "inline-flex",
                              gap: "8px",
                              alignItems: "center",
                              flexWrap: "wrap",
                            }}
                          >
                            {rec.status !== "PAID" && (
                              <button
                                className="purple-pill small blue-pill"
                                onClick={() => openPayModal(rec)}
                              >
                                Pay
                              </button>
                            )}
                            <button
                              className="purple-pill small"
                              onClick={() => openHistoryModal(rec)}
                            >
                              History
                            </button>
                            <button
                              className="purple-pill small"
                              onClick={() => handleDelete(rec)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </Shell>

      {/* Add Utang Modal */}
      {isAddOpen && (
        <div className="modal-overlay" onClick={() => setIsAddOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Add Utang</h2>
                <p>Record a customer's credit balance.</p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setIsAddOpen(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleAddUtang} className="modal-form">
              <div className="form-field">
                <label htmlFor="utang-customer">Customer Name *</label>
                <input
                  id="utang-customer"
                  type="text"
                  required
                  autoFocus
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Aling Nena"
                />
              </div>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="utang-amount">Amount (PHP) *</label>
                  <input
                    id="utang-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="utang-phone">Phone (Optional)</label>
                  <input
                    id="utang-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0917..."
                  />
                </div>
              </div>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="utang-due">Due Date (Optional)</label>
                  <input
                    id="utang-due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="utang-note">Items / Note</label>
                  <input
                    id="utang-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. 2kg rice + sardines"
                  />
                </div>
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-cancel"
                  onClick={() => setIsAddOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-submit" disabled={saving}>
                  {saving ? "Saving…" : "Save Utang ✓"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {payTarget && (
        <div className="modal-overlay" onClick={() => setPayTarget(null)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Record Payment</h2>
                <p>
                  {payTarget.customer_name} · Remaining:{" "}
                  <strong>{formatPHP(payTarget.balance)}</strong>
                </p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setPayTarget(null)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="modal-form">
              <div className="form-field">
                <label htmlFor="pay-amount">Payment Amount (PHP) *</label>
                <input
                  id="pay-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={payTarget.balance}
                  required
                  autoFocus
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="pay-note">Note (Optional)</label>
                <input
                  id="pay-note"
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g. Partial cash payment"
                />
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-cancel"
                  onClick={() => setPayTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-submit" disabled={saving}>
                  {saving ? "Recording…" : "Confirm Payment ✓"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Payment History Modal */}
      {historyTarget && (
        <div className="modal-overlay" onClick={() => setHistoryTarget(null)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Payment History</h2>
                <p>
                  {historyTarget.customer_name} · Total {formatPHP(historyTarget.amount_total)}
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setHistoryTarget(null)}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: "8px 0" }}>
              {loadingPayments ? (
                <p style={{ color: "#69756b" }}>Loading payments…</p>
              ) : payments.length === 0 ? (
                <p style={{ color: "#69756b" }}>No payments recorded yet.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {payments.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "12px 16px",
                        background: "#f4f1e8",
                        borderRadius: "14px",
                        fontSize: "14px",
                      }}
                    >
                      <div>
                        <strong>{formatDate(p.paid_at)}</strong>
                        {p.note && (
                          <div style={{ fontSize: "12px", color: "#475569" }}>{p.note}</div>
                        )}
                      </div>
                      <strong style={{ color: "#176438" }}>{formatPHP(p.amount)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

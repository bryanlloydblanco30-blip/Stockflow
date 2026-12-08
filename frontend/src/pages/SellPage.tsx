import { useCallback, useEffect, useRef, useState } from "react";
import Shell from "../components/Shell";
import type { Navigate } from "../types";
import { api, formatDate, formatPHP, type CartDTO, type ProductDTO, type ReceiptDTO } from "../api";

type ScanFeedback = {
  type: "ok" | "warn" | "error";
  msg: string;
  unknownBarcode?: string;
} | null;

export default function SellPage({ navigate }: { navigate: Navigate }) {
  const [cart, setCart] = useState<CartDTO>({ lines: [], item_count: 0, total: 0 });
  const [sampleProducts, setSampleProducts] = useState<ProductDTO[]>([]);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [searchResults, setSearchResults] = useState<ProductDTO[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [feedback, setFeedback] = useState<ScanFeedback>(null);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [checkoutMode, setCheckoutMode] = useState<"cash" | "utang">("cash");
  const [cashTendered, setCashTendered] = useState("");
  const [utangCustomer, setUtangCustomer] = useState("");
  const [utangNote, setUtangNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptDTO | null>(null);
  const barcodeRef = useRef<HTMLInputElement>(null);
  const scanWrapRef = useRef<HTMLDivElement>(null);

  const showFeedback = (fb: ScanFeedback) => {
    setFeedback(fb);
    if (fb && !fb.unknownBarcode) {
      setTimeout(() => setFeedback(null), 3200);
    }
  };

  const refreshCart = useCallback(async () => {
    try {
      const c = await api.getCart();
      setCart(c);
    } catch (err) {
      showFeedback({
        type: "error",
        msg: err instanceof Error ? err.message : "Failed to sync cart with backend.",
      });
    }
  }, []);

  useEffect(() => {
    refreshCart();
    api
      .getProducts()
      .then((list) => setSampleProducts(list.filter((p) => p.sellable_stock > 0)))
      .catch(() => {});
  }, [refreshCart]);

  // Live search by barcode (BST) or product name (Trie) as the user types
  useEffect(() => {
    const q = barcodeInput.trim();
    if (!q) {
      setSearchResults([]);
      setShowDropdown(false);
      setActiveIdx(-1);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const list = await api.searchProducts(q);
        if (!cancelled) {
          setSearchResults(list);
          setShowDropdown(list.length > 0);
          setActiveIdx(-1);
        }
      } catch {
        if (!cancelled) {
          setSearchResults([]);
          setShowDropdown(false);
        }
      }
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [barcodeInput]);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (scanWrapRef.current && !scanWrapRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, []);

  // Global keyboard shortcuts: Esc closes modals/dropdown, F2 focuses barcode/search input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsCheckoutOpen(false);
        setReceipt(null);
        setShowDropdown(false);
      } else if (e.key === "F2") {
        e.preventDefault();
        barcodeRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const subtotal = cart.total;
  const cashNum = parseFloat(cashTendered) || 0;
  const change = cashNum - subtotal;

  const resetSearchAndFocus = () => {
    setBarcodeInput("");
    setSearchResults([]);
    setShowDropdown(false);
    setActiveIdx(-1);
    barcodeRef.current?.focus();
  };

  const addProductToCart = async (prod: ProductDTO) => {
    try {
      const res = await api.addToCart({ product_id: prod.id, quantity: 1 });
      setCart(res.cart);
      showFeedback({
        type: "ok",
        msg: `Added "${res.product?.name ?? prod.name}" to cart`,
      });
      resetSearchAndFocus();
    } catch (err) {
      showFeedback({
        type: "warn",
        msg: err instanceof Error ? err.message : "Could not add item.",
      });
    }
  };

  const addByBarcodeOrName = async (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    try {
      const res = await api.addToCart({ barcode: code, quantity: 1 });
      if (res.status === "UNKNOWN") {
        const matches = await api.searchProducts(code).catch(() => []);
        if (matches.length === 1) {
          await addProductToCart(matches[0]);
          return;
        }
        if (matches.length > 1) {
          setSearchResults(matches);
          setShowDropdown(true);
          setActiveIdx(0);
          showFeedback({
            type: "warn",
            msg: `Multiple items match "${code}". Select one from the list.`,
          });
          return;
        }
        showFeedback({
          type: "error",
          msg: `Unknown barcode or product: ${code}.`,
          unknownBarcode: code,
        });
        return;
      }
      setCart(res.cart);
      showFeedback({
        type: "ok",
        msg: `Added "${res.product?.name ?? code}" to cart`,
      });
      resetSearchAndFocus();
    } catch (err) {
      showFeedback({
        type: "warn",
        msg: err instanceof Error ? err.message : "Could not add item.",
      });
    }
  };

  const handleSimulateScan = () => {
    if (sampleProducts.length === 0) {
      showFeedback({ type: "warn", msg: "No sellable products available to simulate." });
      return;
    }
    const randomProd = sampleProducts[Math.floor(Math.random() * sampleProducts.length)];
    addByBarcodeOrName(randomProd.barcode);
  };

  const changeQty = async (productId: number, newQty: number) => {
    try {
      const updated = await api.updateCartItem(productId, newQty);
      setCart(updated);
    } catch (err) {
      showFeedback({
        type: "warn",
        msg: err instanceof Error ? err.message : "Could not update quantity.",
      });
    }
  };

  const removeItem = async (productId: number) => {
    try {
      const updated = await api.removeCartItem(productId);
      setCart(updated);
    } catch (err) {
      showFeedback({
        type: "error",
        msg: err instanceof Error ? err.message : "Could not remove item.",
      });
    }
  };

  const handleBarcodeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && searchResults.length > 0) {
      e.preventDefault();
      setShowDropdown(true);
      setActiveIdx((prev) => (prev + 1) % searchResults.length);
      return;
    }
    if (e.key === "ArrowUp" && searchResults.length > 0) {
      e.preventDefault();
      setShowDropdown(true);
      setActiveIdx((prev) => (prev <= 0 ? searchResults.length - 1 : prev - 1));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (showDropdown && activeIdx >= 0 && searchResults[activeIdx]) {
        addProductToCart(searchResults[activeIdx]);
      } else if (barcodeInput.trim()) {
        addByBarcodeOrName(barcodeInput);
      } else if (cart.lines.length > 0) {
        setIsCheckoutOpen(true);
      }
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (checkoutMode === "cash" && cashNum < subtotal) return;
    if (checkoutMode === "utang" && !utangCustomer.trim()) return;
    setSubmitting(true);
    try {
      if (checkoutMode === "utang") {
        const res = await api.checkoutUtang({
          customer_name: utangCustomer.trim(),
          note: utangNote.trim(),
        });
        setReceipt(res.receipt);
        showFeedback({
          type: "ok",
          msg: `Recorded Utang for ${res.utang.customer_name} (${formatPHP(res.utang.amount_total)}).`,
        });
      } else {
        const rec = await api.checkout(cashNum);
        setReceipt(rec);
      }
      setCart({ lines: [], item_count: 0, total: 0 });
      setBarcodeInput("");
      setIsCheckoutOpen(false);
      setCashTendered("");
      setUtangCustomer("");
      setUtangNote("");
      setCheckoutMode("cash");
    } catch (err) {
      showFeedback({
        type: "error",
        msg: err instanceof Error ? err.message : "Checkout failed.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Shell
        active="sell"
        page="sell"
        title="Sell"
        subtitle="Scan barcode or search product by name to build a sale (F2 to focus)"
        navigate={navigate}
      >
        <div className="sell-layout">
          <section className="panel sale-panel">
            <div ref={scanWrapRef} style={{ position: "relative" }}>
              <div className="scan-row">
                <input
                  ref={barcodeRef}
                  aria-label="Barcode or product name"
                  placeholder="Scan barcode or search product name..."
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  onFocus={() => {
                    if (searchResults.length > 0) setShowDropdown(true);
                  }}
                  onKeyDown={handleBarcodeKeyDown}
                  autoFocus
                />
                <button
                  className="purple-pill"
                  onClick={handleSimulateScan}
                  title="Simulate scanning a sample barcode"
                >
                  Simulate Scan
                </button>
              </div>

              {showDropdown && searchResults.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Matching products"
                  style={{
                    position: "absolute",
                    top: "56px",
                    left: 0,
                    right: 0,
                    zIndex: 30,
                    background: "#ffffff",
                    border: "1px solid #dce3d6",
                    borderRadius: "14px",
                    boxShadow: "0 12px 28px rgba(36, 41, 56, 0.14)",
                    maxHeight: "290px",
                    overflowY: "auto",
                  }}
                >
                  {searchResults.map((p, idx) => {
                    const outOfStock = p.sellable_stock <= 0;
                    const isActive = idx === activeIdx;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        disabled={outOfStock}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => addProductToCart(p)}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "12px",
                          padding: "11px 16px",
                          border: "none",
                          borderBottom:
                            idx < searchResults.length - 1 ? "1px solid #eef1ea" : "none",
                          background: isActive ? "#eef5ea" : "transparent",
                          color: "#242938",
                          textAlign: "left",
                          cursor: outOfStock ? "not-allowed" : "pointer",
                          opacity: outOfStock ? 0.5 : 1,
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: "14px" }}>{p.name}</div>
                          <div style={{ fontSize: "12px", color: "#69756b" }}>
                            {p.barcode} · {p.category_name} ·{" "}
                            {outOfStock ? "Out of sellable stock" : `${p.sellable_stock} sellable`}
                          </div>
                        </div>
                        <div style={{ fontWeight: 700, fontSize: "14px", color: "#245c45" }}>
                          {formatPHP(p.selling_price)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {feedback && (
              <div
                style={{
                  padding: "10px 16px",
                  borderRadius: "12px",
                  fontSize: "14px",
                  fontWeight: 600,
                  marginBottom: "8px",
                  background:
                    feedback.type === "ok"
                      ? "#e5efdb"
                      : feedback.type === "warn"
                      ? (feedback.msg.toLowerCase().includes("expired") ? "#fee2e2" : "#fff3cd")
                      : "#fee2e2",
                  color:
                    feedback.type === "ok"
                      ? "#245c45"
                      : feedback.type === "warn"
                      ? (feedback.msg.toLowerCase().includes("expired") ? "#dc2626" : "#856404")
                      : "#991b1b",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                }}
              >
                <span>
                  {feedback.type === "ok" ? "✓ " : feedback.type === "warn" ? "⚠ " : "✗ "}
                  {feedback.msg}
                </span>
                {feedback.unknownBarcode && (
                  <button
                    className="blue-pill"
                    style={{ height: "34px", padding: "0 14px", fontSize: "13px" }}
                    onClick={() => navigate("stock")}
                  >
                    + Register product
                  </button>
                )}
              </div>
            )}

            <div className="table-scroll">
              {cart.lines.length === 0 ? (
                <div style={{ textAlign: "center", padding: "48px 24px", color: "#69756b" }}>
                  <div style={{ fontSize: "36px", marginBottom: "12px" }}>🛒</div>
                  <strong style={{ display: "block", marginBottom: "6px" }}>Cart is empty</strong>
                  <span style={{ fontSize: "14px" }}>
                    Scan a barcode, search by product name, or click Simulate Scan.
                  </span>
                </div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Qty</th>
                      <th>Unit price</th>
                      <th>Line total</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {cart.lines.map((item) => (
                      <tr key={item.product_id}>
                        <td>
                          <div>
                            <strong>{item.product_name}</strong>
                            <div style={{ fontSize: "11px", color: "#69756b" }}>
                              {item.barcode} · {item.sellable_stock} sellable
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="quantity">
                            <button onClick={() => changeQty(item.product_id, item.quantity - 1)}>−</button>
                            <span>{item.quantity}</span>
                            <button
                              onClick={() => changeQty(item.product_id, item.quantity + 1)}
                              disabled={item.quantity >= item.sellable_stock}
                              style={item.quantity >= item.sellable_stock ? { opacity: 0.4 } : {}}
                            >
                              +
                            </button>
                          </div>
                        </td>
                        <td>{formatPHP(item.unit_price)}</td>
                        <td>
                          <strong>{formatPHP(item.subtotal)}</strong>
                        </td>
                        <td>
                          <button
                            className="purple-pill small"
                            onClick={() => removeItem(item.product_id)}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          <aside className="sale-summary">
            <section className="panel summary-card">
              <h3>Summary</h3>
              <p>
                <span>Items</span>
                <strong>{cart.item_count}</strong>
              </p>
              <p>
                <span>Subtotal</span>
                <strong>{formatPHP(subtotal)}</strong>
              </p>
              <p>
                <span>Payment</span>
                <strong>Cash only</strong>
              </p>
              <hr />
              <p className="total">
                <span>Total</span>
                <strong>{formatPHP(subtotal)}</strong>
              </p>
              <button
                className="checkout"
                onClick={() => cart.lines.length > 0 && setIsCheckoutOpen(true)}
                disabled={cart.lines.length === 0}
                style={cart.lines.length === 0 ? { opacity: 0.5, cursor: "not-allowed" } : {}}
              >
                Checkout (Enter)
              </button>
            </section>
            <section className="green-message">
              <strong>
                Sorted by earliest expiry,
                <br />
                expired stock blocked.
              </strong>
              <span>Older stock sells first automatically.</span>
            </section>
          </aside>
        </div>
      </Shell>

      {isCheckoutOpen && (
        <div className="modal-overlay" onClick={() => setIsCheckoutOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Checkout (Cash Only)</h2>
                <p>Confirm cash tendered to deduct stock and complete sale.</p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setIsCheckoutOpen(false)}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCheckout} className="modal-form">
              <div
                style={{
                  background: "#f4f1e8",
                  borderRadius: "16px",
                  padding: "16px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                }}
              >
                {cart.lines.map((item) => (
                  <div
                    key={item.product_id}
                    style={{ display: "flex", justifyContent: "space-between", fontSize: "14px" }}
                  >
                    <span>
                      {item.product_name} × {item.quantity}
                    </span>
                    <strong>{formatPHP(item.subtotal)}</strong>
                  </div>
                ))}
                <hr style={{ borderColor: "#e0dec4", margin: "8px 0" }} />
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontWeight: 700,
                    fontSize: "16px",
                  }}
                >
                  <span>Total</span>
                  <span style={{ color: "#245c45" }}>{formatPHP(subtotal)}</span>
                </div>
              </div>

              <div className="filter-row" style={{ display: "flex", gap: "8px", marginBottom: "4px" }}>
                <button
                  type="button"
                  className={checkoutMode === "cash" ? "blue-pill" : ""}
                  onClick={() => setCheckoutMode("cash")}
                  style={{ flex: 1 }}
                >
                  Cash Payment
                </button>
                <button
                  type="button"
                  className={checkoutMode === "utang" ? "blue-pill" : ""}
                  onClick={() => setCheckoutMode("utang")}
                  style={{ flex: 1 }}
                >
                  Record as Utang
                </button>
              </div>

              {checkoutMode === "cash" ? (
                <>
                  <div className="form-field">
                    <label htmlFor="cash-tendered">Cash Tendered (PHP)</label>
                    <input
                      id="cash-tendered"
                      type="number"
                      step="0.01"
                      min={subtotal}
                      required
                      autoFocus
                      value={cashTendered}
                      onChange={(e) => setCashTendered(e.target.value)}
                      placeholder={`Min ${formatPHP(subtotal)}`}
                    />
                  </div>

                  {cashNum >= subtotal && cashTendered !== "" && (
                    <div
                      style={{
                        background: "#e5efdb",
                        borderRadius: "14px",
                        padding: "12px 16px",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        color: "#245c45",
                        fontWeight: 700,
                        fontSize: "16px",
                      }}
                    >
                      <span>Change</span>
                      <span>{formatPHP(change)}</span>
                    </div>
                  )}

                  {cashNum > 0 && cashNum < subtotal && (
                    <div
                      style={{
                        background: "#fee2e2",
                        borderRadius: "14px",
                        padding: "10px 16px",
                        color: "#991b1b",
                        fontSize: "14px",
                        fontWeight: 600,
                      }}
                    >
                      ✗ Cash is {formatPHP(subtotal - cashNum)} short.
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="form-field">
                    <label htmlFor="utang-checkout-name">Customer Name *</label>
                    <input
                      id="utang-checkout-name"
                      type="text"
                      required
                      autoFocus
                      value={utangCustomer}
                      onChange={(e) => setUtangCustomer(e.target.value)}
                      placeholder="e.g. Aling Nena"
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="utang-checkout-note">Note (Optional)</label>
                    <input
                      id="utang-checkout-note"
                      type="text"
                      value={utangNote}
                      onChange={(e) => setUtangNote(e.target.value)}
                      placeholder="e.g. Pay on Friday"
                    />
                  </div>
                </>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-cancel"
                  onClick={() => setIsCheckoutOpen(false)}
                >
                  Cancel (Esc)
                </button>
                <button
                  type="submit"
                  className="btn-submit"
                  disabled={
                    submitting ||
                    (checkoutMode === "cash" && (cashNum < subtotal || cashTendered === "")) ||
                    (checkoutMode === "utang" && !utangCustomer.trim())
                  }
                >
                  {submitting
                    ? "Processing…"
                    : checkoutMode === "utang"
                      ? "Save as Utang ✓"
                      : "Confirm Sale ✓"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {receipt && (
        <div className="modal-overlay" onClick={() => setReceipt(null)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 style={{ color: "#245c45" }}>✓ Sale Complete (#{receipt.transaction_id})</h2>
                <p>Receipt — {formatDate(receipt.date_time)}</p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setReceipt(null)}>
                ✕
              </button>
            </div>

            <div
              style={{
                background: "#f4f1e8",
                borderRadius: "16px",
                padding: "20px",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                fontFamily: "monospace",
              }}
            >
              <div style={{ textAlign: "center", fontWeight: 700, fontSize: "16px", marginBottom: "4px" }}>
                StockFlow — Point of Sale
              </div>
              <div style={{ textAlign: "center", fontSize: "12px", color: "#69756b", marginBottom: "8px" }}>
                Tx #{receipt.transaction_id} · {formatDate(receipt.date_time)}
              </div>
              {receipt.lines.map((line) => (
                <div
                  key={line.product_id}
                  style={{ display: "flex", justifyContent: "space-between", fontSize: "14px" }}
                >
                  <span>
                    {line.product_name} × {line.quantity}
                  </span>
                  <span>{formatPHP(line.subtotal)}</span>
                </div>
              ))}
              <hr style={{ borderColor: "#c5c2b0", margin: "8px 0" }} />
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
                <span>TOTAL</span>
                <span>{formatPHP(receipt.total)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#69756b" }}>
                <span>Cash</span>
                <span>{formatPHP(receipt.cash_given)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, color: "#245c45" }}>
                <span>CHANGE</span>
                <span>{formatPHP(receipt.change)}</span>
              </div>
            </div>

            {receipt.low_stock_alerts.length > 0 && (
              <div
                style={{
                  background: "#fff3cd",
                  color: "#856404",
                  borderRadius: "12px",
                  padding: "10px 14px",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                ⚠ Low-stock alert:{" "}
                {receipt.low_stock_alerts
                  .map((a) => `${a.product_name} (${a.remaining_stock} left)`)
                  .join(", ")}
              </div>
            )}

            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setReceipt(null)}>
                Close
              </button>
              <button
                className="btn-submit"
                onClick={() => {
                  setReceipt(null);
                  barcodeRef.current?.focus();
                }}
              >
                New Sale
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

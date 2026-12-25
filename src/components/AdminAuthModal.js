"use client";

import { useState } from "react";

export default function AdminAuthModal({ open, title, description, onClose, onSave }) {
  const [keyInput, setKeyInput] = useState("");

  if (!open) return null;

  function handleSubmit(e) {
    e.preventDefault();
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    onSave(trimmed);
    setKeyInput("");
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-card">
        <h3 className="section-title" style={{ marginBottom: 6 }}>
          {title || "Admin Key Required"}
        </h3>
        <p className="section-desc" style={{ marginBottom: 16 }}>
          {description ||
            "Enter your server ADMIN_API_KEY to authorize protected actions. It is stored only in this browser tab's session."}
        </p>
        <form onSubmit={handleSubmit} className="stack" style={{ gap: 12 }}>
          <div>
            <label className="field-label" htmlFor="admin-api-key-input">
              ADMIN_API_KEY
            </label>
            <input
              id="admin-api-key-input"
              type="password"
              className="input input-pill"
              placeholder="Paste admin key..."
              autoComplete="off"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
            />
          </div>
          <div className="btn-row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={!keyInput.trim()}>
              Unlock
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

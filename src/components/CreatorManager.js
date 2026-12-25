"use client";

import { useState } from "react";

export default function CreatorManager({
  creators,
  activeCreator,
  onSelectCreator,
  onAddCreator,
  adding,
}) {
  const [showForm, setShowForm] = useState(false);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    if (!username.trim() || !displayName.trim()) return;
    const ok = await onAddCreator({
      username: username.trim(),
      display_name: displayName.trim(),
    });
    if (ok) {
      setUsername("");
      setDisplayName("");
      setShowForm(false);
    }
  }

  return (
    <section className="glass-card" aria-label="Creator Management">
      <div className="section-head">
        <div>
          <h2 className="section-title">Creators</h2>
          <p className="section-desc">
            Default archive targets @vmogsurmom (Humble mogger). Add more TikTok handles as needed.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setShowForm((v) => !v)}
        >
          {showForm ? "Close" : "+ Add Creator"}
        </button>
      </div>

      <div className="btn-row">
        {creators.map((c) => {
          const isActive = activeCreator === c.username;
          return (
            <button
              key={c.username}
              type="button"
              className={`btn btn-sm ${isActive ? "btn-primary" : ""}`}
              onClick={() => onSelectCreator(c.username)}
            >
              @{c.username}
              {c.display_name ? ` · ${c.display_name}` : ""}
            </button>
          );
        })}
        <button
          type="button"
          className={`btn btn-sm ${activeCreator === "all" ? "btn-primary" : "btn-ghost"}`}
          onClick={() => onSelectCreator("all")}
        >
          All Creators
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="controls-row" style={{ marginTop: 14 }}>
          <div>
            <label className="field-label" htmlFor="new-creator-username">
              TikTok Username
            </label>
            <input
              id="new-creator-username"
              type="text"
              className="input input-pill"
              placeholder="@examplecreator"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="new-creator-display">
              Display Name
            </label>
            <input
              id="new-creator-display"
              type="text"
              className="input input-pill"
              placeholder="Creator Name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div className="btn-row">
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={adding || !username.trim() || !displayName.trim()}
            >
              {adding ? "Saving..." : "Save Creator"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

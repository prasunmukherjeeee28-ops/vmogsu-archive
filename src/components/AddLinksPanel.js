"use client";

import { useEffect, useState } from "react";

export default function AddLinksPanel({
  activeCreator,
  creators,
  initialSharedText,
  adminKey,
  onRequireAdminKey,
  onInvalidAdminKey,
  onSubmitted,
  onToast,
}) {
  const [text, setText] = useState("");
  const [defaultCreator, setDefaultCreator] = useState(
    activeCreator !== "all" ? activeCreator : creators[0]?.username || "vmogsurmom"
  );
  const [submitting, setSubmitting] = useState(false);
  const [lastOutcome, setLastOutcome] = useState(null);

  useEffect(() => {
    if (activeCreator !== "all") {
      setDefaultCreator(activeCreator);
    }
  }, [activeCreator]);

  useEffect(() => {
    if (initialSharedText) {
      setText(initialSharedText);
      onToast("Shared TikTok link loaded — tap Add Links to archive.");
    }
  }, [initialSharedText, onToast]);

  async function handlePasteFromClipboard() {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip || !clip.trim()) {
        onToast("Clipboard is empty.");
        return;
      }
      setText((prev) => (prev.trim() ? `${prev.trim()}\n${clip.trim()}` : clip.trim()));
      onToast("Pasted from clipboard.");
    } catch {
      onToast("Clipboard access blocked — long-press inside the box to paste.");
    }
  }

  async function submitWithKey(keyToUse) {
    setSubmitting(true);
    setLastOutcome(null);

    try {
      const res = await fetch("/api/links", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": keyToUse,
        },
        body: JSON.stringify({
          text,
          creatorUsername: defaultCreator,
        }),
      });
      const data = await res.json();

      if (res.status === 401) {
        onInvalidAdminKey((newKey) => submitWithKey(newKey));
        onToast("Invalid admin key — please re-enter.");
        return;
      }

      setLastOutcome(data);

      if (!res.ok || !data.ok) {
        onToast(data.error || "Could not submit links.");
        return;
      }

      const { added, duplicates, invalid, unverified } = data.summary;
      const parts = [];
      if (added) parts.push(`${added} added`);
      if (unverified) parts.push(`${unverified} unverified`);
      if (duplicates) parts.push(`${duplicates} duplicate`);
      if (invalid) parts.push(`${invalid} invalid`);
      onToast(parts.join(" · ") || "Done");

      if (added > 0 && invalid === 0) {
        setText("");
      }
      onSubmitted(data);
    } catch {
      onToast("Network error while saving links.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!text.trim() || submitting) return;
    if (!adminKey) {
      onRequireAdminKey((newKey) => submitWithKey(newKey));
      return;
    }
    submitWithKey(adminKey);
  }

  return (
    <section className="glass-card" aria-label="Add TikTok Links">
      <div className="section-head">
        <div>
          <h2 className="section-title">Add TikTok Links</h2>
          <p className="section-desc">
            Paste one URL, multiple URLs, or full TikTok share text. Protected by your Admin Key; short links resolve safely server-side and duplicates are skipped.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="stack" style={{ gap: 12 }}>
        <div>
          <label className="field-label" htmlFor="tiktok-urls-input">
            TikTok URL(s)
          </label>
          <textarea
            id="tiktok-urls-input"
            className="textarea"
            placeholder={
              "https://www.tiktok.com/@vmogsurmom/video/...\nhttps://vm.tiktok.com/..."
            }
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
          />
        </div>

        <div className="btn-row" style={{ justifyContent: "space-between" }}>
          <div className="btn-row">
            <select
              aria-label="Fallback creator username"
              className="select"
              style={{ width: "auto", minWidth: 160, borderRadius: 999, padding: "8px 14px", fontSize: "0.82rem" }}
              value={defaultCreator}
              onChange={(e) => setDefaultCreator(e.target.value)}
            >
              {creators.map((c) => (
                <option key={c.username} value={c.username}>
                  Fallback: @{c.username}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handlePasteFromClipboard}
            >
              Paste
            </button>

            {text && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setText("");
                  setLastOutcome(null);
                }}
              >
                Clear
              </button>
            )}
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={!text.trim() || submitting}
          >
            {submitting ? "Adding..." : "Add Links"}
          </button>
        </div>
      </form>

      {lastOutcome && !lastOutcome.ok && (
        <div className="banner banner-err" style={{ marginTop: 12 }}>
          {lastOutcome.error}
        </div>
      )}

      {lastOutcome?.ok && lastOutcome.results?.length > 0 && (
        <div className="submission-summary">
          <div className="banner banner-ok">
            Processed {lastOutcome.summary.total} link(s):{" "}
            <strong>{lastOutcome.summary.added} added</strong>
            {lastOutcome.summary.unverified > 0
              ? ` (${lastOutcome.summary.unverified} unverified)`
              : ""}
            , {lastOutcome.summary.duplicates} duplicate, {lastOutcome.summary.invalid} invalid.
          </div>

          {lastOutcome.results.map((r, idx) => (
            <div className="submission-item" key={`${r.input}-${idx}`}>
              <a
                href={r.record?.resolved_url || r.record?.canonical_url || r.canonical_url || r.input}
                target="_blank"
                rel="noopener noreferrer"
                className="result-url"
                style={{ maxWidth: "70%", overflowWrap: "anywhere" }}
              >
                {r.record?.resolved_url || r.record?.canonical_url || r.canonical_url || r.input}
              </a>
              <span
                className={
                  r.status === "added"
                    ? "badge badge-verified"
                    : r.status === "added_unverified"
                    ? "badge badge-unverified"
                    : r.status === "duplicate"
                    ? "badge badge-decoded"
                    : "badge"
                }
                style={
                  r.status === "invalid"
                    ? {
                        background: "rgba(225,29,72,0.14)",
                        color: "#fecdd3",
                        borderColor: "rgba(251,113,133,0.35)",
                      }
                    : undefined
                }
              >
                {r.status === "added"
                  ? `Added · ${r.record?.upload_date_ist || "IST"}`
                  : r.status === "added_unverified"
                  ? "Saved (Unverified)"
                  : r.status === "duplicate"
                  ? "Duplicate"
                  : r.error || "Invalid"}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";

export default function WaybackDiscoveryPanel({
  activeCreator,
  adminKey,
  onRequireAdminKey,
  onInvalidAdminKey,
  onToast,
  onImported,
}) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async (key = adminKey, showFeedback = false) => {
    if (!key) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/wayback?creator=${encodeURIComponent(activeCreator === "all" ? "vmogsurmom" : activeCreator)}&status=pending`, {
        cache: "no-store",
        headers: { "x-admin-key": key },
      });
      const data = await res.json();
      if (res.status === 401) {
        onInvalidAdminKey((newKey) => load(newKey, showFeedback));
        return;
      }
      if (!res.ok || !data.ok) throw new Error(data.error || "Could not load review queue.");
      const candidates = data.candidates || [];
      setItems(candidates);
      if (showFeedback) {
        onToast(candidates.length
          ? `Queue refreshed: ${candidates.length} pending candidate(s).`
          : "Queue refreshed. No pending candidates.");
      }
    } catch (error) {
      onToast(error.message || "Could not load Wayback review queue.");
    } finally {
      setLoading(false);
    }
  }, [activeCreator, adminKey, onInvalidAdminKey, onToast]);

  useEffect(() => {
    if (adminKey) load(adminKey);
  }, [adminKey, activeCreator]); // load is stable for the same rendered inputs.

  async function scan(key) {
    setScanning(true);
    try {
      const res = await fetch("/api/wayback", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-key": key },
        body: JSON.stringify({ creatorUsername: activeCreator === "all" ? "vmogsurmom" : activeCreator }),
      });
      const data = await res.json();
      if (res.status === 401) {
        onInvalidAdminKey((newKey) => scan(newKey));
        return;
      }
      if (!res.ok || !data.ok) throw new Error(data.error || "Wayback scan failed.");
      onToast(`Wayback found ${data.found} matching URL(s); ${data.newlyQueued} new candidate(s) queued.`);
      await load(key);
    } catch (error) {
      onToast(error.message || "Wayback scan failed.");
    } finally {
      setScanning(false);
    }
  }

  async function review(id, action) {
    if (!adminKey) {
      onRequireAdminKey((key) => reviewWithKey(id, action, key));
      return;
    }
    return reviewWithKey(id, action, adminKey);
  }

  async function reviewWithKey(id, action, key) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/wayback/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-admin-key": key },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (res.status === 401) {
        onInvalidAdminKey((newKey) => reviewWithKey(id, action, newKey));
        return;
      }
      if (!res.ok || !data.ok) throw new Error(data.error || "Review action failed.");
      setItems((prev) => prev.filter((item) => item.id !== id));
      if (action === "approve") {
        onToast(data.alreadyArchived ? "This link was already in the archive." : "Approved and added to the archive.");
        if (!data.alreadyArchived) onImported?.();
      } else {
        onToast("Candidate rejected.");
      }
    } catch (error) {
      onToast(error.message || "Review action failed.");
    } finally {
      setBusyId("");
    }
  }

  const captureLabel = (stamp) => {
    if (!/^\d{14}$/.test(stamp || "")) return "Unknown capture date";
    return `${stamp.slice(0,4)}-${stamp.slice(4,6)}-${stamp.slice(6,8)} ${stamp.slice(8,10)}:${stamp.slice(10,12)}:${stamp.slice(12,14)} UTC`;
  };

  return (
    <section className="glass-card" aria-label="Wayback Discovery">
      <div className="section-head">
        <div>
          <h2 className="section-title">Wayback Discovery</h2>
          <p className="section-desc">
            Check the Internet Archive's public CDX index for saved TikTok video URLs. Results stay in a review queue until you approve them.
          </p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn btn-ghost btn-sm" disabled={!adminKey || loading} onClick={() => load(adminKey, true)}>
            {loading ? "Loading..." : "Refresh queue"}
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!adminKey || scanning} onClick={() => scan(adminKey)}>
            {scanning ? "Scanning..." : "Scan Wayback CDX"}
          </button>
        </div>
      </div>
      <p className="section-desc">
        Rate-limited to avoid repeated CDX requests. A capture date is when the page was saved, not the TikTok upload date. No replay pages or video files are fetched.
      </p>
      {!adminKey && <div className="banner banner-warn">Unlock Admin to scan and review candidates.</div>}
      {adminKey && items.length === 0 && <div className="empty-state">{loading ? "Loading candidates..." : "No pending candidates. Run a scan to check the public index."}</div>}
      {items.map((item) => (
        <div className="submission-item" key={item.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ minWidth: 0, flex: "1 1 260px" }}>
            <a href={item.canonical_url} target="_blank" rel="noreferrer" style={{ overflowWrap: "anywhere" }}>
              {item.canonical_url}
            </a>
            <div className="section-desc">Wayback capture: {captureLabel(item.capture_timestamp)}</div>
            <div className="section-desc">Video ID: {item.video_id}</div>
          </div>
          <div className="btn-row">
            <button type="button" className="btn btn-primary btn-sm" disabled={busyId === item.id} onClick={() => review(item.id, "approve")}>
              {busyId === item.id ? "Saving..." : "Approve & add"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busyId === item.id} onClick={() => review(item.id, "reject")}>
              Reject
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

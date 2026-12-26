"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AddLinksPanel from "../components/AddLinksPanel.js";
import AdminAuthModal from "../components/AdminAuthModal.js";
import CreatorManager from "../components/CreatorManager.js";
import DashboardStats from "../components/DashboardStats.js";
import DateSearchPanel from "../components/DateSearchPanel.js";
import Header from "../components/Header.js";
import ResultsList from "../components/ResultsList.js";
import Toast from "../components/Toast.js";
import WaybackDiscoveryPanel from "../components/WaybackDiscoveryPanel.js";
import { DEFAULT_CREATOR } from "../lib/constants.js";
import { getCurrentMonthIst, getTodayIst } from "../lib/istDate.js";

const SESSION_KEY_NAME = "vmogsu_admin_api_key";

export default function HomePage() {
  const todayIst = useMemo(() => getTodayIst(), []);
  const currentMonthIst = useMemo(() => getCurrentMonthIst(), []);

  const [creators, setCreators] = useState([DEFAULT_CREATOR]);
  const [activeCreator, setActiveCreator] = useState(DEFAULT_CREATOR.username);
  const [stats, setStats] = useState(null);
  const [dbUnconfigured, setDbUnconfigured] = useState(false);

  // Date search state
  const [mode, setMode] = useState("date");
  const [date, setDate] = useState(todayIst);
  const [month, setMonth] = useState(currentMonthIst);
  const [from, setFrom] = useState(todayIst);
  const [to, setTo] = useState(todayIst);
  const [statusFilter, setStatusFilter] = useState("");

  // Results state
  const PAGE_SIZE = 100;
  const [results, setResults] = useState([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [filterLabel, setFilterLabel] = useState("");
  const [utcBounds, setUtcBounds] = useState(null);
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  // Selection & bulk delete
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [deleting, setDeleting] = useState(false);
  const [addingCreator, setAddingCreator] = useState(false);

  // Admin modal
  const [adminKey, setAdminKey] = useState("");
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);

  // Share target & toast
  const [sharedText, setSharedText] = useState("");
  const [toast, setToast] = useState("");

  const showToast = useCallback((msg) => {
    setToast(msg);
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => setToast(""), 3000);
  }, []);

  const getReadHeaders = useCallback(
    (keyOverride) => {
      const k = keyOverride ?? adminKey;
      return k ? { "x-admin-key": k } : {};
    },
    [adminKey]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.sessionStorage.getItem(SESSION_KEY_NAME);
    if (saved) setAdminKey(saved);

    const params = new URLSearchParams(window.location.search);
    const shared = params.get("shared");
    if (shared) {
      setSharedText(shared);
      window.history.replaceState({}, "", "/");
    }
  }, []);

  const buildSearchQuery = useCallback(
    (overrides = {}) => {
      const m = overrides.mode ?? mode;
      const c = overrides.creator ?? activeCreator;
      const params = new URLSearchParams();
      params.set("creator", c);
      params.set("mode", m);
      if (m === "date") params.set("date", overrides.date ?? date);
      if (m === "month") params.set("month", overrides.month ?? month);
      if (m === "range") {
        params.set("from", overrides.from ?? from);
        params.set("to", overrides.to ?? to);
      }
      const st = overrides.status ?? statusFilter;
      if (st) params.set("status", st);
      if (overrides.includePagination !== false) {
        params.set("limit", String(overrides.limit ?? PAGE_SIZE));
        params.set("offset", String(overrides.offset ?? 0));
      }
      return params.toString();
    },
    [mode, activeCreator, date, month, from, to, statusFilter]
  );

  const loadCreators = useCallback(
    async (keyOverride) => {
      try {
        const res = await fetch("/api/creators", {
          cache: "no-store",
          headers: getReadHeaders(keyOverride),
        });
        if (res.status === 401) return;
        const data = await res.json();
        if (data.creators?.length) {
          setCreators(data.creators);
        }
      } catch {
        // Keep default creator
      }
    },
    [getReadHeaders]
  );

  const loadDashboard = useCallback(
    async (creatorOverride, keyOverride) => {
      const c = creatorOverride ?? activeCreator;
      try {
        const res = await fetch(`/api/dashboard?creator=${encodeURIComponent(c)}`, {
          cache: "no-store",
          headers: getReadHeaders(keyOverride),
        });
        if (res.status === 401) return;
        const data = await res.json();
        if (data.configured === false) {
          setDbUnconfigured(true);
          setStats(data);
          return;
        }
        setDbUnconfigured(false);
        if (data.ok) {
          setStats(data);
        }
      } catch {
        // Leave prior state
      }
    },
    [activeCreator, getReadHeaders]
  );

  const runSearch = useCallback(
    async (overrides = {}, keyOverride) => {
      setLoadingResults(true);
      setResultsError("");
      setSelectedIds(new Set());
      try {
        const qs = buildSearchQuery(overrides);
        const res = await fetch(`/api/links?${qs}`, {
          cache: "no-store",
          headers: getReadHeaders(keyOverride),
        });
        if (res.status === 401) {
          setResultsError("Admin key required to view this private archive.");
          setAdminModalOpen(true);
          return;
        }
        const data = await res.json();
        if (data.configured === false) {
          setDbUnconfigured(true);
          setResults([]);
          setTotal(0);
          setResultsError(data.error || "Database not configured.");
          return;
        }
        setDbUnconfigured(false);
        if (!res.ok || !data.ok) {
          setResultsError(data.error || "Failed to load links.");
          return;
        }
        setResults(data.items || []);
        setTotal(data.total || 0);
        setOffset(data.offset || 0);
        setHasMore(Boolean(data.hasMore));
        setFilterLabel(data.filterLabel || "");
        setUtcBounds(data.utcBounds || null);
      } catch {
        setResultsError("Network error while searching archive.");
      } finally {
        setLoadingResults(false);
      }
    },
    [buildSearchQuery, getReadHeaders]
  );

  useEffect(() => {
    const saved =
      typeof window !== "undefined"
        ? window.sessionStorage.getItem(SESSION_KEY_NAME) || ""
        : "";
    loadCreators(saved);
    loadDashboard(undefined, saved);
    runSearch({ mode: "date", date: todayIst }, saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRefresh() {
    setRefreshing(true);
    await Promise.all([loadCreators(), loadDashboard(), runSearch()]);
    setRefreshing(false);
    showToast("Archive refreshed.");
  }

  function handleSelectCreator(username) {
    setActiveCreator(username);
    loadDashboard(username);
    runSearch({ creator: username });
  }

  function handleSelectToday() {
    setMode("date");
    setDate(todayIst);
    runSearch({ mode: "date", date: todayIst });
  }

  async function handleCopy(text, message = "Copied!") {
    try {
      await navigator.clipboard.writeText(text);
      showToast(message);
    } catch {
      showToast("Copy failed — copy manually from the link field.");
    }
  }

  function handleCopyAll() {
    if (results.length === 0) return;
    // Prefer resolved canonical URL over shortened share URL
    const allUrls = results.map((item) => item.resolved_url || item.original_url).join("\n");
    handleCopy(allUrls, `Copied ${results.length} matching URL(s).`);
  }

  async function handleExportTxt() {
    if (results.length === 0) return;
    try {
      const qs = buildSearchQuery({ includePagination: false });
      const res = await fetch(`/api/export?${qs}`, {
        cache: "no-store",
        headers: getReadHeaders(),
      });
      if (res.status === 401) {
        setPendingAction(() => (k) => handleExportTxtWithKey(k));
        setAdminModalOpen(true);
        showToast("Admin key required to export.");
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || "Export failed.");
        return;
      }
      const blob = await res.blob();
      const disp = res.headers.get("content-disposition") || "";
      const match = disp.match(/filename="([^"]+)"/);
      const filename = match ? match[1] : `vmogsu-archive-${activeCreator}.txt`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Exported ${filename}`);
    } catch {
      showToast("Export failed due to network error.");
    }
  }

  async function handleExportTxtWithKey(keyOverride) {
    try {
      const qs = buildSearchQuery({ includePagination: false });
      const res = await fetch(`/api/export?${qs}`, {
        cache: "no-store",
        headers: getReadHeaders(keyOverride),
      });
      if (!res.ok) {
        showToast("Export failed.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vmogsu-archive-${activeCreator}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      showToast("Export failed.");
    }
  }

  function handleToggleSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleSelectAll() {
    setSelectedIds(new Set(results.map((item) => item.id)));
  }

  function handleClearSelection() {
    setSelectedIds(new Set());
  }

  function saveAdminKey(key) {
    setAdminKey(key);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(SESSION_KEY_NAME, key);
    }
    setAdminModalOpen(false);
    showToast("Admin key saved for this session.");

    if (pendingAction) {
      const action = pendingAction;
      setPendingAction(null);
      action(key);
    } else {
      loadCreators(key);
      loadDashboard(undefined, key);
      runSearch({}, key);
    }
  }

  function clearAdminKey() {
    setAdminKey("");
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(SESSION_KEY_NAME);
    }
    showToast("Admin key cleared.");
  }

  async function executeBulkDelete(keyToUse) {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    setDeleting(true);
    try {
      const res = await fetch("/api/links", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": keyToUse,
        },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (res.status === 401) {
        clearAdminKey();
        setPendingAction(() => (k) => executeBulkDelete(k));
        setAdminModalOpen(true);
        showToast("Invalid admin key — please re-enter.");
        return;
      }
      if (!res.ok || !data.ok) {
        showToast(data.error || "Failed to delete selected records.");
        return;
      }
      showToast(`Deleted ${data.deletedCount} record(s).`);
      setSelectedIds(new Set());
      await Promise.all([loadDashboard(), runSearch()]);
    } catch {
      showToast("Network error during delete.");
    } finally {
      setDeleting(false);
    }
  }

  function handleDeleteSelected() {
    if (selectedIds.size === 0) return;
    if (!window.confirm(`Delete ${selectedIds.size} selected record(s) from the archive?`)) {
      return;
    }
    if (!adminKey) {
      setPendingAction(() => (k) => executeBulkDelete(k));
      setAdminModalOpen(true);
      return;
    }
    executeBulkDelete(adminKey);
  }

  async function executeAddCreator(payload, keyToUse) {
    setAddingCreator(true);
    try {
      const res = await fetch("/api/creators", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": keyToUse,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.status === 401) {
        clearAdminKey();
        setPendingAction(() => (k) => executeAddCreator(payload, k));
        setAdminModalOpen(true);
        showToast("Invalid admin key — please re-enter.");
        return false;
      }
      if (!res.ok || !data.ok) {
        showToast(data.error || "Could not add creator.");
        return false;
      }
      await loadCreators();
      showToast(`Added @${data.creator.username}.`);
      return true;
    } catch {
      showToast("Network error while adding creator.");
      return false;
    } finally {
      setAddingCreator(false);
    }
  }

  function handleAddCreator(payload) {
    if (!adminKey) {
      setPendingAction(() => (k) => executeAddCreator(payload, k));
      setAdminModalOpen(true);
      return Promise.resolve(false);
    }
    return executeAddCreator(payload, adminKey);
  }

  const activeCreatorObj = creators.find((c) => c.username === activeCreator);

  return (
    <main className="app-shell">
      <Header
        activeCreator={activeCreator}
        adminUnlocked={Boolean(adminKey)}
        onOpenAdminModal={() => setAdminModalOpen(true)}
        onClearAdminKey={clearAdminKey}
        onRefresh={handleRefresh}
        refreshing={refreshing}
      />

      {dbUnconfigured && (
        <div className="banner banner-warn" style={{ marginBottom: 16 }}>
          <strong>Database setup required:</strong> Configure <code>SUPABASE_URL</code>,{" "}
          <code>SUPABASE_SERVICE_ROLE_KEY</code>, and <code>ADMIN_API_KEY</code> in your
          environment (and run <code>database/schema.sql</code> in Supabase SQL Editor).
        </div>
      )}

      <div className="stack">
        <DashboardStats
          stats={stats}
          activeCreator={activeCreator}
          activeCreatorDisplayName={activeCreatorObj?.display_name}
          onCopy={handleCopy}
        />

        <AddLinksPanel
          activeCreator={activeCreator}
          creators={creators}
          initialSharedText={sharedText}
          adminKey={adminKey}
          onRequireAdminKey={(actionFn) => {
            setPendingAction(() => actionFn);
            setAdminModalOpen(true);
          }}
          onInvalidAdminKey={(actionFn) => {
            clearAdminKey();
            setPendingAction(() => actionFn);
            setAdminModalOpen(true);
          }}
          onToast={showToast}
          onSubmitted={async (data) => {
            if (data.summary?.added > 0) {
              await Promise.all([loadDashboard(), runSearch()]);
            }
          }}
        />

        <WaybackDiscoveryPanel
          activeCreator={activeCreator}
          adminKey={adminKey}
          onRequireAdminKey={(actionFn) => {
            setPendingAction(() => actionFn);
            setAdminModalOpen(true);
          }}
          onInvalidAdminKey={(actionFn) => {
            clearAdminKey();
            setPendingAction(() => actionFn);
            setAdminModalOpen(true);
          }}
          onToast={showToast}
          onImported={async () => {
            await Promise.all([loadDashboard(), runSearch()]);
          }}
        />

        <DateSearchPanel
          mode={mode}
          setMode={setMode}
          date={date}
          setDate={setDate}
          month={month}
          setMonth={setMonth}
          from={from}
          setFrom={setFrom}
          to={to}
          setTo={setTo}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          todayIst={todayIst}
          loading={loadingResults}
          onSearch={() => runSearch()}
          onSelectToday={handleSelectToday}
        />

        <ResultsList
          items={results}
          total={total}
          filterLabel={filterLabel}
          utcBounds={utcBounds}
          selectedIds={selectedIds}
          onToggleSelect={handleToggleSelect}
          onSelectAll={handleSelectAll}
          onClearSelection={handleClearSelection}
          onCopyAll={handleCopyAll}
          onCopyOne={handleCopy}
          onDeleteSelected={handleDeleteSelected}
          onExportTxt={handleExportTxt}
          deleting={deleting}
          loading={loadingResults}
          error={resultsError}
          offset={offset}
          pageSize={PAGE_SIZE}
          hasMore={hasMore}
          onPrevPage={() => runSearch({ offset: Math.max(0, offset - PAGE_SIZE) })}
          onNextPage={() => runSearch({ offset: offset + PAGE_SIZE })}
        />

        <CreatorManager
          creators={creators}
          activeCreator={activeCreator}
          onSelectCreator={handleSelectCreator}
          onAddCreator={handleAddCreator}
          adding={addingCreator}
        />
      </div>

      <footer className="footer-note">
        VMOGSU ARCHIVE stores only publicly accessible TikTok video URLs and metadata — no video
        files are downloaded, hosted, or streamed. This archive contains only links that have been
        submitted and collected; it does not claim to contain every video posted by a creator.
        Snowflake timestamp decoding (<code>BigInt(videoId) &gt;&gt; 32n</code>) is an undocumented
        heuristic, not an official TikTok guarantee.
      </footer>

      <AdminAuthModal
        open={adminModalOpen}
        onClose={() => {
          setAdminModalOpen(false);
          setPendingAction(null);
        }}
        onSave={saveAdminKey}
      />

      <Toast message={toast} />
    </main>
  );
}

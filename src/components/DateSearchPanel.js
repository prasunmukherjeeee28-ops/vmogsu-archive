"use client";

export default function DateSearchPanel({
  mode,
  setMode,
  date,
  setDate,
  month,
  setMonth,
  from,
  setFrom,
  to,
  setTo,
  statusFilter,
  setStatusFilter,
  todayIst,
  loading,
  onSearch,
  onSelectToday,
}) {
  function handleSubmit(e) {
    e.preventDefault();
    onSearch();
  }

  return (
    <section className="glass-card" aria-label="IST Upload Date Search">
      <div className="section-head">
        <div>
          <h2 className="section-title">Search by Upload Date (IST)</h2>
          <p className="section-desc">
            Filter collected links using exact Asia/Kolkata boundaries (00:00:00 IST to 23:59:59 IST).
          </p>
        </div>

        <div className="mode-tabs" role="tablist" aria-label="Search mode">
          {[
            { id: "date", label: "Specific Date" },
            { id: "month", label: "Month" },
            { id: "range", label: "Date Range" },
            { id: "all", label: "All Links" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              className={`mode-tab ${mode === tab.id ? "active" : ""}`}
              onClick={() => setMode(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="stack" style={{ gap: 14 }}>
        <div className="controls-row">
          {mode === "date" && (
            <div>
              <label className="field-label" htmlFor="search-date">
                Upload Date (IST)
              </label>
              <input
                id="search-date"
                type="date"
                className="input input-pill"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          )}

          {mode === "month" && (
            <div>
              <label className="field-label" htmlFor="search-month">
                Month (IST)
              </label>
              <input
                id="search-month"
                type="month"
                className="input input-pill"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </div>
          )}

          {mode === "range" && (
            <>
              <div>
                <label className="field-label" htmlFor="search-from">
                  From Date (IST)
                </label>
                <input
                  id="search-from"
                  type="date"
                  className="input input-pill"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="search-to">
                  To Date (IST)
                </label>
                <input
                  id="search-to"
                  type="date"
                  className="input input-pill"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </div>
            </>
          )}

          <div>
            <label className="field-label" htmlFor="status-filter">
              Verification Status
            </label>
            <select
              id="status-filter"
              className="select input-pill"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="decoded_snowflake">Decoded (Snowflake)</option>
              <option value="verified">Verified</option>
              <option value="unverified">Unverified only</option>
            </select>
          </div>
        </div>

        <div className="btn-row">
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? "Searching..." : "Search Archive"}
          </button>
          <button type="button" className="btn btn-sm" onClick={onSelectToday}>
            Today ({todayIst})
          </button>
        </div>
      </form>
    </section>
  );
}

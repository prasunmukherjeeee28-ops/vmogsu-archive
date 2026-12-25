"use client";

import { useEffect, useState } from "react";

export default function Header({
  activeCreator,
  adminUnlocked,
  onOpenAdminModal,
  onClearAdminKey,
  onRefresh,
  refreshing,
}) {
  const [installPrompt, setInstallPrompt] = useState(null);

  useEffect(() => {
    function handleBeforeInstall(e) {
      e.preventDefault();
      setInstallPrompt(e);
    }
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
  }, []);

  async function handleInstallClick() {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    setInstallPrompt(null);
  }

  return (
    <header className="top-header">
      <div className="brand-group">
        <div className="brand-mark" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path
              d="M4.5 5.5L12 17.5L19.5 5.5"
              stroke="url(#vmogsuGrad)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M6.5 20.5H17.5"
              stroke="#7dd3fc"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="12" cy="7.5" r="1.8" fill="#e0f2fe" />
            <defs>
              <linearGradient id="vmogsuGrad" x1="4.5" y1="5.5" x2="19.5" y2="17.5" gradientUnits="userSpaceOnUse">
                <stop stopColor="#38bdf8" />
                <stop offset="1" stopColor="#22d3ee" />
              </linearGradient>
            </defs>
          </svg>
        </div>
        <div>
          <h1 className="brand-title">VMOGSU ARCHIVE</h1>
          <p className="brand-subtitle">
            {activeCreator === "all"
              ? "All tracked creators · IST (Asia/Kolkata)"
              : `@${activeCreator} · IST (Asia/Kolkata)`}
          </p>
        </div>
      </div>

      <div className="header-actions">
        {installPrompt && (
          <button type="button" className="btn btn-primary btn-sm" onClick={handleInstallClick}>
            Install App
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onRefresh}
          disabled={refreshing}
        >
          {refreshing ? "Refreshing..." : "Refresh"}
        </button>
        {adminUnlocked ? (
          <button type="button" className="btn btn-sm" onClick={onClearAdminKey}>
            Admin Unlocked
          </button>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenAdminModal}>
            Admin Key
          </button>
        )}
      </div>
    </header>
  );
}

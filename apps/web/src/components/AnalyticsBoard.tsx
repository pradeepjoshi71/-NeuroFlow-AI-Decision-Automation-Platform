import { type FormEvent, useEffect, useMemo, useState } from "react";

import { NeuroflowApiClient } from "../lib/api";
import {
  formatNumber,
  formatTimestamp,
  isoAtEndOfDayLocal,
  isoAtMidnightLocal,
} from "../lib/formatters";
import type { UsageSummaryResponse } from "../types/domain";

type BannerTone = "success" | "error" | "info";

interface AnalyticsBoardProps {
  api: NeuroflowApiClient;
  organizationId: string;
  onMessage: (tone: BannerTone, message: string) => void;
}

function todayDateInputValue(): string {
  return new Date().toISOString().slice(0, 10);
}

function thirtyDaysAgoDateInputValue(): string {
  return new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function AnalyticsBoard(props: AnalyticsBoardProps) {
  const [fromDate, setFromDate] = useState(thirtyDaysAgoDateInputValue());
  const [toDate, setToDate] = useState(todayDateInputValue());
  const [summary, setSummary] = useState<UsageSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const totalUnits = useMemo(
    () =>
      summary?.totals.reduce((accumulator, item) => accumulator + item.totalUnits, 0) ?? 0,
    [summary],
  );
  const totalRequests = useMemo(
    () =>
      summary?.totals.reduce((accumulator, item) => accumulator + item.requestCount, 0) ?? 0,
    [summary],
  );
  const maxUnits = useMemo(
    () => Math.max(1, ...(summary?.totals.map((item) => item.totalUnits) ?? [1])),
    [summary],
  );

  useEffect(() => {
    if (!props.organizationId) {
      setSummary(null);
      return;
    }
    void refresh();
  }, [props.organizationId]);

  async function refresh(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!props.organizationId || loading) {
      return;
    }
    setLoading(true);
    try {
      const response = await props.api.getUsageSummary(
        props.organizationId,
        isoAtMidnightLocal(fromDate),
        isoAtEndOfDayLocal(toDate),
      );
      setSummary(response);
      props.onMessage("info", "Usage summary refreshed.");
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to load usage summary.",
      );
    } finally {
      setLoading(false);
    }
  }

  if (!props.organizationId) {
    return (
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Analytics</p>
          <h2>Select an organization to view usage insights</h2>
        </header>
      </section>
    );
  }

  return (
    <div className="grid-two">
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Billing Signals</p>
          <h2>Usage dashboard</h2>
        </header>
        <form className="inline-fields" onSubmit={refresh}>
          <label className="field">
            <span>From</span>
            <input
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
            />
          </label>
          <label className="field">
            <span>To</span>
            <input
              type="date"
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
            />
          </label>
          <button className="button primary align-end" type="submit" disabled={loading}>
            {loading ? "Loading..." : "Refresh"}
          </button>
        </form>
        {summary && (
          <div className="stats-grid">
            <article className="stat">
              <p className="stat-label">Total Requests</p>
              <p className="stat-value">{formatNumber(totalRequests)}</p>
            </article>
            <article className="stat">
              <p className="stat-label">Total Units</p>
              <p className="stat-value">{formatNumber(totalUnits)}</p>
            </article>
            <article className="stat">
              <p className="stat-label">Period Start</p>
              <p className="stat-value small">{formatTimestamp(summary.periodStart)}</p>
            </article>
            <article className="stat">
              <p className="stat-label">Period End</p>
              <p className="stat-value small">{formatTimestamp(summary.periodEnd)}</p>
            </article>
          </div>
        )}
      </section>
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Breakdown</p>
          <h2>Service operations</h2>
        </header>
        {!summary || summary.totals.length === 0 ? (
          <p className="muted">No usage events in this period.</p>
        ) : (
          <div className="stack-small">
            {summary.totals.map((item) => {
              const width = Math.max(5, (item.totalUnits / maxUnits) * 100);
              return (
                <article className="usage-row" key={`${item.service}-${item.operation}`}>
                  <p className="strong">
                    {item.service} / {item.operation}
                  </p>
                  <div className="usage-bar-track">
                    <div className="usage-bar-fill" style={{ width: `${width}%` }} />
                  </div>
                  <p className="muted small">
                    requests: {formatNumber(item.requestCount)} | units:{" "}
                    {formatNumber(item.totalUnits)}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

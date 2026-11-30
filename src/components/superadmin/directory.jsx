import { useCallback, useEffect, useRef, useState } from "react";
import api from "../../api/api";
import { formatCount } from "./format";

// Shared plumbing for the read-only Super Admin lists: debounced search, extra
// filters, paging, and stale-response protection.

export const PER_PAGE = 20;

export function useDirectory(path, filters = {}, errorText = "We could not load this list. Please try again.") {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const filterKey = JSON.stringify(filters);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setError("");
    try {
      const response = await api.get(path, {
        params: { ...JSON.parse(filterKey), search: query, page, per_page: PER_PAGE },
      });
      if (request === latest.current) setData(response.data);
    } catch (err) {
      if (request === latest.current) {
        setData(null);
        setError(err?.response?.data?.message || errorText);
      }
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [path, filterKey, query, page, errorText]);

  useEffect(() => {
    load();
  }, [load]);

  // Changing a filter returns to the first page.
  useEffect(() => {
    setPage(1);
  }, [filterKey]);

  return { search, setSearch, query, page, setPage, data, loading, error, load };
}

export function Pager({ page, setPage, total, loading, noun }) {
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  if (!total) return null;
  if (total <= PER_PAGE) {
    return <p className="sd-count">{formatCount(total)} {total === 1 ? noun : `${noun}s`}</p>;
  }
  return (
    <div className="sd-pager">
      <button type="button" className="sa-btn" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>
        Previous
      </button>
      <span>
        Page {page} of {pages} · {formatCount(total)} {noun}s
      </span>
      <button type="button" className="sa-btn" disabled={page >= pages || loading} onClick={() => setPage(page + 1)}>
        Next
      </button>
    </div>
  );
}

export function LoadError({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="sa-alert" role="alert">
      {error}{" "}
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

export const directoryStyles = `
.sd-toolbar { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; margin-bottom: 14px; }
.sd-search, .sd-select { padding: 10px 12px; border: 1px solid var(--border-strong, #d8dee9); border-radius: 10px; font: inherit; font-size: 13px; background: var(--surface, #fff); color: inherit; }
.sd-search { flex: 1; min-width: 220px; }
.sd-pager { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 14px; font-size: 13px; color: var(--text-muted, #64748b); }
.sd-count { margin: 12px 0 0; font-size: 12px; color: var(--text-muted, #64748b); }
.sd-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.sd-chips .sa-tag { margin-left: 0; }
`;

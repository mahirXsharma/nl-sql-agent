"use client"

import React, { useState } from "react";

type Plan = {
  cost: number,
  estimatedRows: number,
  nodeType: string,
}

export default function Home() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [sql, setSql] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [approval, setApproval] = useState(false);
  const [cancelled, setCancelled] = useState(false);

  const [plan, setPlan] = useState<Plan | null>(null)

  async function runAsk(payload: { question: string } | { approvedSql: string }) {
    setApproval(false);
    setLoading(true);
    setError("");
    setCancelled(false);
    setRows([]);
    setPlan(null);
    setSql("");

    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Query failed");
        if (data.sql) setSql(data.sql);
      } else {

        if (data.needsApproval) setApproval(true);

        setSql(data.sql);
        setRows(data.rows);
        setPlan({
          cost: data.cost,
          estimatedRows: data.estimatedRows,
          nodeType: data.nodeType,
        });

      }
    } catch {
      setError("Network error talking to /api/ask");
    } finally {
      setLoading(false);
    }

  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    runAsk({ question: q });
  }

  async function handleApproval() {
    runAsk({ approvedSql: sql });
  }
  return (
    <div>
      <div className="flex flex-col h-screen">
        <div className="flex-1 overflow-y-auto p-6">
          {loading && <p className="mt-4">Thinking...</p>}
          {error && <p className="mt-4 text-red-400">{error}</p>}

          {!loading && !error && !approval && !cancelled && sql && rows.length === 0 && (
            <div>
              No matching rows found
            </div>
          )}
          {cancelled && <p className="mt-4 text-zinc-400">Query cancelled.</p>}
          {rows.length > 0 && (
            <table className="mt-4 border-collapse border">
              <thead>
                <tr>
                  {Object.keys(rows[0]).map((col) => (
                    <th key={col} className="border px-4 py-2 text-left">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i}>
                    {Object.keys(row).map((col) => (
                      <td key={col} className="border px-4 py-2">
                        {String(row[col] ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}


          {sql && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-zinc-400">
                View SQL
              </summary>
              <pre className="mt-2 overflow-x-auto bg-zinc-900 p-3 text-sm text-green-400">
                {sql}
              </pre>
              {plan && (
                <div className="mt-3 text-xs text-zinc-400">
                  Est. Cost: {plan.cost} · Est. Rows: {plan.estimatedRows} · Node: {plan.nodeType}
                </div>
              )}

            </details>
          )}
        </div>

        {approval && (
          <div className="mx-auto my-3 w-full max-w-xl rounded-lg border border-amber-500/40 bg-amber-950/30 p-4">
            <p className="text-sm font-medium text-amber-300">
              Heavy query detected — approval required
            </p>
            <p className="mt-1 text-xs text-zinc-300">
              Est. Cost: {plan?.cost} · Est. Rows: {plan?.estimatedRows} · Node: {plan?.nodeType}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={handleApproval}
                className="cursor-pointer rounded bg-amber-500 px-3 py-1.5 text-sm font-medium text-black hover:bg-amber-400"
              >
                Run Anyway
              </button>
              <button
                type="button"
                onClick={() => { setApproval(false); setCancelled(true) }}
                className="cursor-pointer rounded border border-zinc-600 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <form className="flex justify-center p-4" onSubmit={(e) => handleSubmit(e)}>
          <input
            type="text"
            placeholder="Write Your Query Here"
            className="border-2 p-2"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button disabled={loading}>Submit</button>
        </form>
      </div>

    </div>
  );
}

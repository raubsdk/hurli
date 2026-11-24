import type { Timings } from "./Execution";

/** 0.08 ms · 4.3 ms · 120 ms, from microseconds. */
function milliseconds(micros: number): string {
  const ms = micros / 1000;
  return `${ms.toFixed(ms < 1 ? 2 : ms < 100 ? 1 : 0)} ms`;
}

/**
 * One call's phases as a waterfall. libcurl's marks are cumulative and can stay 0 when a phase is skipped (a reused
 * connection has no DNS or connect), so each phase runs from the previous mark to the larger of the two.
 */
export function Timing({ timings }: { timings: Timings | null }) {
  if (!timings) return <p className="px-4 py-3 text-sm text-muted">No timing reported for this call.</p>;
  const marks: [string, number][] = [
    ["DNS lookup", timings.nameLookup],
    ["Connect", timings.connect],
    ...(timings.appConnect ? [["TLS handshake", timings.appConnect] as [string, number]] : []),
    ["Request sent", timings.preTransfer],
    ["Waiting for response", timings.startTransfer],
    ["Download", timings.total],
  ];
  const total = Math.max(timings.total, 1);
  let cursor = 0;
  const phases = marks.map(([label, mark]) => {
    const start = cursor;
    cursor = Math.max(cursor, mark);
    return { label, start, duration: cursor - start };
  });
  return (
    <table className="response-timing">
      <caption className="sr-only">Time spent in each phase of the request</caption>
      <thead><tr><th scope="col">Phase</th><th scope="col">Time</th><th scope="col"><span className="sr-only">Waterfall</span></th></tr></thead>
      <tbody>
        {phases.map(({ label, start, duration }) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{milliseconds(duration)}</td>
            <td aria-hidden="true">
              <div className="timing-track"><div className="timing-bar" style={{ marginLeft: `${(start / total) * 100}%`, width: `max(2px, ${(duration / total) * 100}%)` }} /></div>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><th scope="row">Total</th><td>{milliseconds(timings.total)}</td><td /></tr></tfoot>
    </table>
  );
}

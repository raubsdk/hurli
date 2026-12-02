import type { ReactNode } from "react";
import { Ban, CircleAlert, CircleX, Clock, Globe, ShieldAlert, TimerOff, Unplug } from "lucide-react";
import type { ExecutionState } from "./Execution";

type RunRecord = ExecutionState["results"][string];

interface Description { icon: ReactNode; title: string; detail: string; failed: boolean }

const icon = (Icon: typeof CircleAlert) => <Icon size={16} aria-hidden="true" />;

/** What a finished run means, in words. Null while it runs, and when it passed. */
export function describe(record: RunRecord): Description | null {
  if (record.stop === "cancelled") return { icon: icon(Ban), title: "Cancelled", detail: "No responses from this run are available.", failed: false };
  if (record.stop === "limit") return { icon: icon(TimerOff), title: "Stopped after 60 seconds", detail: "Hurli stops a run after 60 seconds. Hurl reports only when a file finishes, so no responses from this run are available, including earlier requests.", failed: true };
  if (record.stop === "launch") return { icon: icon(CircleAlert), title: "Hurl couldn’t start", detail: record.error ?? "", failed: true };
  if (record.error) return { icon: icon(CircleAlert), title: "Couldn’t run this file", detail: record.error, failed: true };
  const result = record.result;
  if (!result?.failure) return null;
  const { kind, line } = result.failure;
  const at = line ? ` at line ${line}` : "";
  // A failure after the first request leaves the earlier responses in place.
  const earlier = result.entries.some((entry) => entry.calls.length) && kind !== "assertion" ? " Responses from earlier requests are still available." : "";
  switch (kind) {
    case "syntax": return { icon: icon(CircleAlert), title: "Syntax error", detail: `Hurl couldn’t parse this file${at}. The details below show where.`, failed: true };
    case "assertion": {
      const asserts = result.entries.flatMap((entry) => entry.asserts);
      const failed = asserts.filter((assertion) => !assertion.success).length;
      return { icon: icon(CircleX), title: "Assertion failed", detail: failed ? `${failed} of ${asserts.length} assertions failed${at}.` : `An assertion failed${at}.`, failed: true };
    }
    case "timeout": return { icon: icon(Clock), title: "Timed out", detail: `The server didn’t respond in time${at}. Hurli allows 10 seconds to connect and 30 per request; a max-time option in the file overrides that, in milliseconds unless it has a unit.${earlier}`, failed: true };
    case "tls": return { icon: icon(ShieldAlert), title: "TLS error", detail: `The secure connection failed${at}. Check the server’s certificate, and that the URL’s scheme and port are right.${earlier}`, failed: true };
    case "connection": return { icon: icon(Unplug), title: "Couldn’t connect", detail: `Nothing accepted the connection${at}. Check the host and port, and that the server is running.${earlier}`, failed: true };
    case "dns": return { icon: icon(Globe), title: "Host not found", detail: `The host name couldn’t be resolved${at}. Check the URL and your network.${earlier}`, failed: true };
    case "variable": {
      const name = /you must set the variable (\S+)/.exec(result.diagnostics)?.[1];
      return { icon: icon(CircleAlert), title: "Missing variable", detail: `${name ? `{{${name}}}` : "A variable"} has no value${at}. Choose an environment that sets it, or capture it in an earlier request.${earlier}`, failed: true };
    }
    case "file": {
      const path = /unauthorized access to file (.+), check --file-root option/.exec(result.diagnostics)?.[1];
      return { icon: icon(ShieldAlert), title: "File outside this request’s folder", detail: `${path ? `“${path}”` : "A file"}${at} isn’t in the folder this request is in, or below it, so Hurl won’t send it. Move the file there.${earlier}`, failed: true };
    }
    case "runtime": return { icon: icon(CircleAlert), title: "Request failed", detail: `Hurl stopped${at}. The details below say why.${earlier}`, failed: true };
    case "engine": return { icon: icon(CircleAlert), title: "Hurl error", detail: `Hurl exited unexpectedly${result.exitCode !== null ? ` (exit ${result.exitCode})` : ""}. The details below say why.`, failed: true };
  }
}

/** The run's outcome above the response. Assertion failures offer a jump to the Tests view. */
export function Outcome({ record, onShowTests }: { record: RunRecord; onShowTests: () => void }) {
  const description = describe(record);
  if (!description) return null;
  return (
    <div className="run-outcome" role={description.failed ? "alert" : "status"} data-failed={description.failed || undefined}>
      {description.icon}
      <div className="min-w-0 flex-1">
        <p className="font-medium">{description.title}</p>
        {description.detail && <p className="mt-0.5 text-muted">{description.detail}</p>}
      </div>
      {record.result?.failure?.kind === "assertion" && <button type="button" className="request-button" onClick={onShowTests}>Show tests</button>}
    </div>
  );
}

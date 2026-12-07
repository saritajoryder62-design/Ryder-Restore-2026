"use client";

import { useEffect, useState } from "react";
import { Check, Play, Send, X } from "lucide-react";
import type {
  AgentQueue,
  AgentRun,
  ApprovalStats,
  EmailDraft,
  HealthCheck,
  PrepTask,
  TriageSummary,
} from "@/lib/agent/schemas";
import type { SpendStats } from "@/lib/agent/pricing";
import { GUARD_PREFIX } from "@/lib/agent/draft-guard";
import { useAdminApi, type AdminApi } from "@/components/AdminApi";
import styles from "./AgentQueuePanel.module.css";

// Daily check, prep tasks and the email drafts waiting for approval //

interface Toast {
  tone: "ok" | "error";
  text: string;
}

interface TriageResponse {
  ok: boolean;
  error?: string;
  health?: HealthCheck | null;
  triage?: TriageSummary;
  queue?: AgentQueue;
}

const HEALTH_LABEL: Record<HealthCheck["status"], string> = {
  ok: "Healthy",
  degraded: "Partly checked",
  failed: "Check failed",
};

const DID_NOT_SAVE = "That did not go through. Try again in a moment.";

const OUTCOME_LABEL: Record<AgentRun["outcome"], string> = {
  ok: "Done",
  nothing_to_do: "Nothing to do",
  not_configured: "Not set up",
  failed: "Failed",
};

const NO_AUDIT =
  "Not recorded yet. Run supabase/migrations/agent_audit.sql in the Supabase SQL editor.";

// Small helpers //
async function call(fetcher: AdminApi["fetch"], url: string, method: "POST" | "PATCH", body: unknown) {
  try {
    const response = await fetcher(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => null)) as
      | (Record<string, unknown> & { ok?: boolean; error?: string })
      | null;
    if (!response.ok || !data?.ok) return { ok: false as const, error: data?.error ?? DID_NOT_SAVE };
    return { ok: true as const, data };
  } catch {
    return { ok: false as const, error: DID_NOT_SAVE };
  }
}

function checkedAt(iso: string) {
  return new Date(iso).toLocaleString("en-NZ", {
    timeZone: "Pacific/Auckland",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function percent(part: number, whole: number) {
  return whole === 0 ? 0 : Math.round((part / whole) * 100);
}

function nzd(amount: number | null) {
  if (amount === null) return "—";
  return amount < 0.01 ? "< $0.01" : `$${amount.toFixed(2)}`;
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function spendLine(spend: SpendStats) {
  let line = `Last 30 days: ${plural(spend.runs, "run", "runs")}, ${nzd(spend.costNzd)} in total.`;
  if (spend.unpricedRuns > 0) line += ` ${plural(spend.unpricedRuns, "run has", "runs have")} no price.`;
  line += ` ${plural(spend.escalatedRuns, "run", "runs")} retried on the larger model.`;
  return line;
}

function triageMessage(triage: TriageSummary | undefined, health: HealthCheck | null | undefined) {
  const parts: string[] = [];
  if (health) parts.push(`Health check: ${HEALTH_LABEL[health.status].toLowerCase()}.`);
  if (triage?.message) parts.push(triage.message);
  else if (triage) {
    parts.push(
      `Added ${triage.tasksCreated} prep ${triage.tasksCreated === 1 ? "task" : "tasks"} and ${triage.draftsCreated} ${triage.draftsCreated === 1 ? "draft" : "drafts"}.`,
    );
  }
  return parts.join(" ");
}

export function AgentQueuePanel({ initial }: { initial: AgentQueue }) {
  const { fetch: apiFetch } = useAdminApi();
  // State //
  const [tasks, setTasks] = useState<PrepTask[]>(initial.tasks);
  const [drafts, setDrafts] = useState<EmailDraft[]>(initial.drafts);
  const [lastCheck, setLastCheck] = useState<HealthCheck | null>(initial.lastCheck);
  const [runs, setRuns] = useState<AgentRun[] | null>(initial.runs);

  // The health check only tests the site and database. If the newest triage run
  // failed (for example the API key ran out of credit), the badge must not say
  // "Healthy", so it drops to amber and names the AI as the problem.
  const latestRun = runs?.[0];
  const aiFailing = latestRun?.outcome === "failed";
  const badgeStatus = lastCheck && aiFailing && lastCheck.status === "ok" ? "degraded" : lastCheck?.status;
  const [approvals, setApprovals] = useState<ApprovalStats | null>(initial.approvals);
  const [spend, setSpend] = useState<SpendStats | null>(initial.spend);
  const [running, setRunning] = useState(false);
  const [showChecks, setShowChecks] = useState(false);
  // Ids with a request in flight, so a row cannot be clicked twice.
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<Toast | null>(null);

  // Toasts clear themselves; errors stay a little longer //
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.tone === "error" ? 9000 : 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const openTasks = tasks.filter((task) => task.status === "todo").length;

  // Actions //
  function setBusyFor(id: string, on: boolean) {
    setBusy((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function runTriage() {
    setRunning(true);
    setToast(null);
    const result = await call(apiFetch, "/api/agent/daily-triage", "POST", { runSyntheticCheck: true });
    setRunning(false);

    if (!result.ok) {
      setToast({ tone: "error", text: result.error });
      return;
    }

    const data = result.data as unknown as TriageResponse;
    if (data.queue?.ready) {
      setTasks(data.queue.tasks);
      setDrafts(data.queue.drafts);
      setLastCheck(data.queue.lastCheck);
      setRuns(data.queue.runs);
      setApprovals(data.queue.approvals);
      setSpend(data.queue.spend);
    } else if (data.health) {
      setLastCheck(data.health);
    }

    const problem = data.health?.status === "failed" || (data.triage && !data.triage.ran);
    setToast({ tone: problem ? "error" : "ok", text: triageMessage(data.triage, data.health) });
    if (data.health?.status === "failed") setShowChecks(true);
  }

  async function toggleTask(task: PrepTask) {
    const status = task.status === "todo" ? "done" : "todo";
    const apply = (value: PrepTask["status"]) =>
      setTasks((list) => list.map((t) => (t.id === task.id ? { ...t, status: value } : t)));

    // Tick straight away, and put it back if the save fails.
    apply(status);
    setBusyFor(task.id, true);
    const result = await call(apiFetch, "/api/agent/update-status", "PATCH", {
      kind: "prep_task",
      id: task.id,
      status,
    });
    setBusyFor(task.id, false);

    if (!result.ok) {
      apply(task.status);
      setToast({ tone: "error", text: result.error });
    }
  }

  function editDraft(id: string, change: Partial<Pick<EmailDraft, "subject" | "body">>) {
    setDrafts((list) => list.map((draft) => (draft.id === id ? { ...draft, ...change } : draft)));
  }

  async function sendDraft(draft: EmailDraft) {
    setBusyFor(draft.id, true);
    const result = await call(apiFetch, "/api/agent/send-draft", "POST", {
      draftId: draft.id,
      subject: draft.subject,
      body: draft.body,
    });
    setBusyFor(draft.id, false);

    if (!result.ok) {
      setToast({ tone: "error", text: result.error });
      return;
    }
    setDrafts((list) => list.filter((d) => d.id !== draft.id));
    setToast({ tone: "ok", text: `Sent to ${String(result.data.sentTo)}.` });
  }

  async function dismissDraft(draft: EmailDraft) {
    setBusyFor(draft.id, true);
    const result = await call(apiFetch, "/api/agent/update-status", "PATCH", {
      kind: "email_draft",
      id: draft.id,
      status: "dismissed",
    });
    setBusyFor(draft.id, false);

    if (!result.ok) {
      setToast({ tone: "error", text: result.error });
      return;
    }
    setDrafts((list) => list.filter((d) => d.id !== draft.id));
    setToast({ tone: "ok", text: `Dismissed the draft for ${draft.customerName}.` });
  }

  // Before the migration has been run there is nothing to show but how to fix it //
  if (!initial.ready) {
    return (
      <section className={styles.panel} aria-label="Daily check and triage">
        <p className={styles.eyebrow}>Daily check and triage</p>
        <p className={styles.notice} role="status">
          {initial.notice}
        </p>
      </section>
    );
  }

  return (
    <section className={styles.panel} aria-label="Daily check and triage">
      {/* Control bar */}
      <header className={styles.bar}>
        <div>
          <p className={styles.eyebrow}>Daily check and triage</p>
          <h2 className={styles.heading}>Today&rsquo;s queue</h2>
        </div>

        <div className={styles.controls}>
          {lastCheck ? (
            <button
              type="button"
              className={styles.badge}
              data-status={badgeStatus}
              title={aiFailing ? latestRun?.error ?? "The last AI run failed." : undefined}
              aria-expanded={showChecks}
              aria-controls="agent-health-checks"
              onClick={() => setShowChecks((open) => !open)}
            >
              <span className={styles.dot} aria-hidden />
              {aiFailing && lastCheck.status === "ok" ? "Site OK · AI failing" : HEALTH_LABEL[lastCheck.status]}
              <span className={styles.badgeTime}>{checkedAt(lastCheck.createdAt)}</span>
            </button>
          ) : (
            <span className={styles.badge} data-status="none">
              <span className={styles.dot} aria-hidden />
              No check run yet
            </span>
          )}

          <button type="button" className={styles.primary} onClick={runTriage} disabled={running}>
            <Play size={15} strokeWidth={1.75} aria-hidden />
            {running ? "Running…" : "Run Daily Check & Triage"}
          </button>
        </div>
      </header>

      {showChecks && lastCheck && (
        <ul id="agent-health-checks" className={styles.checks}>
          {lastCheck.checks.map((check) => (
            <li key={check.name} className={styles.check} data-result={check.result}>
              <span className={styles.checkName}>
                {check.name} · {check.result}
              </span>
              <span className={styles.checkDetail}>{check.detail}</span>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.columns}>
        {/* Prep tasks */}
        <div>
          <h3 className={styles.subheading}>
            Prep tasks <span className={styles.count}>{openTasks} to do</span>
          </h3>

          {tasks.length === 0 ? (
            <p className={styles.empty}>No prep tasks. Run the check to plan the next 72 hours.</p>
          ) : (
            <ul className={styles.tasks}>
              {tasks.map((task) => (
                <li key={task.id} className={styles.task} data-done={task.status === "done"}>
                  <label className={styles.taskLabel}>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={task.status === "done"}
                      disabled={busy.has(task.id)}
                      onChange={() => toggleTask(task)}
                    />
                    <span>
                      <span className={styles.taskTitle}>
                        {task.title}
                        {task.priority === "high" && <span className={styles.high}>High</span>}
                      </span>
                      {task.notes && <span className={styles.taskNotes}>{task.notes}</span>}
                      {task.sessionLabel && (
                        <span className={styles.taskSession}>{task.sessionLabel}</span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Email drafts */}
        <div>
          <h3 className={styles.subheading}>
            Email drafts <span className={styles.count}>{drafts.length} pending</span>
          </h3>

          {drafts.length === 0 ? (
            <p className={styles.empty}>No drafts waiting. Nothing is sent without your approval.</p>
          ) : (
            <div className={styles.draftGroups}>
              {groupByDay(drafts).map((group, groupIndex) => (
              <details key={group.day} className={styles.draftGroup} open={groupIndex === 0}>
                <summary className={styles.groupSummary}>
                  <span>{group.label}</span>
                  <span className={styles.count}>
                    {group.drafts.length} draft{group.drafts.length === 1 ? "" : "s"}
                  </span>
                </summary>
            <ul className={styles.drafts}>
              {group.drafts.map((draft) => {
                const working = busy.has(draft.id);
                const held = draft.summary?.startsWith(GUARD_PREFIX) ?? false;
                return (
                  <li key={draft.id} className={styles.draft}>
                    <details>
                    <summary className={styles.draftSummary}>
                      <span className={styles.draftName}>{draft.customerName}</span>
                      <span className={styles.draftSubject}>{draft.subject}</span>
                      {held && <span className={styles.heldTag}>Check</span>}
                    </summary>
                    <div className={styles.draftHead}>
                      <div className={styles.draftWho}>
                        <p className={styles.draftName}>{draft.customerName}</p>
                        <p className={styles.draftEmail}>{draft.customerEmail}</p>
                      </div>
                      <span className={styles.tag} data-synthetic={draft.isSynthetic}>
                        {draft.isSynthetic ? "Synthetic" : "Live"}
                      </span>
                    </div>

                    {draft.summary && (
                      <p className={styles.summary} data-held={held}>
                        {draft.summary}
                      </p>
                    )}

                    <label className={styles.fieldLabel} htmlFor={`subject-${draft.id}`}>
                      Subject
                    </label>
                    <input
                      id={`subject-${draft.id}`}
                      type="text"
                      className={styles.input}
                      value={draft.subject}
                      disabled={working}
                      onChange={(event) => editDraft(draft.id, { subject: event.target.value })}
                    />

                    <label className={styles.fieldLabel} htmlFor={`body-${draft.id}`}>
                      {draft.kind === "booking" ? "Pre-arrival note" : "Reply"}
                    </label>
                    <textarea
                      id={`body-${draft.id}`}
                      className={styles.textarea}
                      rows={9}
                      value={draft.body}
                      disabled={working}
                      onChange={(event) => editDraft(draft.id, { body: event.target.value })}
                    />

                    {draft.isSynthetic && (
                      <p className={styles.hint}>
                        Test draft: sending delivers it to your own inbox, not this address.
                      </p>
                    )}

                    <div className={styles.actions}>
                      <button
                        type="button"
                        className={styles.primary}
                        disabled={working || !draft.subject.trim() || !draft.body.trim()}
                        onClick={() => sendDraft(draft)}
                      >
                        <Send size={15} strokeWidth={1.75} aria-hidden />
                        {working ? "Working…" : "Approve & Send"}
                      </button>
                      <button
                        type="button"
                        className={styles.secondary}
                        disabled={working}
                        onClick={() => dismissDraft(draft)}
                      >
                        <X size={15} strokeWidth={1.75} aria-hidden />
                        Dismiss
                      </button>
                    </div>
                    </details>
                  </li>
                );
              })}
            </ul>
              </details>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Audit: what happened to the AI's drafts, and what each run cost */}
      <div className={styles.audit}>
        <div>
          <h3 className={styles.subheading}>
            Approvals, last 30 days
            {approvals && approvals.decided > 0 && (
              <span className={styles.count}>{approvals.decided} decided</span>
            )}
          </h3>
          {approvals === null ? (
            <p className={styles.empty}>{NO_AUDIT}</p>
          ) : approvals.decided === 0 ? (
            <p className={styles.empty}>
              No customer drafts sent or dismissed yet. Test drafts do not count.
            </p>
          ) : (
            <p className={styles.auditStat}>
              Sent as drafted: {percent(approvals.sentAsDrafted, approvals.decided)}%, edited:{" "}
              {percent(approvals.sentEdited, approvals.decided)}%, dismissed:{" "}
              {percent(approvals.dismissed, approvals.decided)}%
            </p>
          )}
        </div>

        <div>
          <h3 className={styles.subheading}>Recent runs</h3>
          {spend && spend.runs > 0 && <p className={styles.auditStat}>{spendLine(spend)}</p>}
          {runs === null ? (
            <p className={styles.empty}>{NO_AUDIT}</p>
          ) : runs.length === 0 ? (
            <p className={styles.empty}>No runs logged yet.</p>
          ) : (
            <div className={styles.runsWrap}>
              <table className={styles.runs}>
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Result</th>
                    <th scope="col">Made</th>
                    <th scope="col">Tokens in / out</th>
                    <th scope="col">Est. cost (NZD)</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => (
                    <tr key={run.id} data-outcome={run.outcome}>
                      <td>
                        {checkedAt(run.startedAt)}
                        <span className={styles.runMeta}>
                          {run.source === "cron" ? "Daily cron" : "Button"} · {run.model}
                        </span>
                      </td>
                      <td>
                        {OUTCOME_LABEL[run.outcome]}
                        {run.error && <span className={styles.runMeta}>{run.error}</span>}
                      </td>
                      <td>
                        {run.tasksCreated} {run.tasksCreated === 1 ? "task" : "tasks"},{" "}
                        {run.draftsCreated} {run.draftsCreated === 1 ? "draft" : "drafts"}
                      </td>
                      <td className={styles.num}>
                        {run.inputTokens.toLocaleString("en-NZ")} /{" "}
                        {run.outputTokens.toLocaleString("en-NZ")}
                      </td>
                      <td className={styles.num}>{nzd(run.estCostNzd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Toast */}
      <div className={styles.toastRegion} role="status" aria-live="polite">
        {toast && (
          <div className={styles.toast} data-tone={toast.tone}>
            {toast.tone === "ok" && <Check size={15} strokeWidth={2} aria-hidden />}
            <span>{toast.text}</span>
            <button
              type="button"
              className={styles.toastClose}
              aria-label="Dismiss message"
              onClick={() => setToast(null)}
            >
              <X size={14} strokeWidth={1.75} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

// Drafts grouped by the NZ day they were written, newest day first //
function groupByDay(drafts: EmailDraft[]) {
  const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" });
  const dayLabel = new Intl.DateTimeFormat("en-NZ", {
    timeZone: "Pacific/Auckland",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const groups = new Map<string, { day: string; label: string; drafts: EmailDraft[] }>();
  for (const draft of drafts) {
    const date = new Date(draft.createdAt);
    const day = dayKey.format(date);
    const group = groups.get(day) ?? { day, label: dayLabel.format(date), drafts: [] };
    group.drafts.push(draft);
    groups.set(day, group);
  }
  return [...groups.values()].sort((a, b) => b.day.localeCompare(a.day));
}

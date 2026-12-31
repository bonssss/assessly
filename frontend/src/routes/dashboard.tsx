import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Award, CheckCircle2, CreditCard, FileText, ListChecks } from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { PageHeader, Section, Stat, StatusBadge, btn, td } from "@/components/ui-kit";
import { ScrollReveal } from "@/components/ScrollReveal";
import { StudyCoach } from "@/components/StudyCoach";
import { StudentAnalyticsChart } from "@/components/StudentAnalyticsChart";
import { api } from "@/lib/api";
import type { StudyInsights } from "@/lib/api/insights.api";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Assessly" },
      { name: "description", content: "Your exam preparation overview." },
      { property: "og:title", content: "Dashboard — Assessly" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { user, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [departments, setDepartments] = useState<any[]>([]);
  const [trialUsage, setTrialUsage] = useState<any>(null);
  const [entitlementStatus, setEntitlementStatus] = useState<any>(null);
  const [examHistory, setExamHistory] = useState<any[]>([]);
  const [recentQuestions, setRecentQuestions] = useState<any[]>([]);
  const [insights, setInsights] = useState<StudyInsights | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate({ to: "/login" });
      return;
    }

    if (user) {
      Promise.all([
        api.auth.getMe().catch(() => null),
        api.entitlements.getStatus().catch(() => null),
        api.exams.getHistory().catch(() => []),
        api.questions.list({ limit: 4 }).catch(() => ({ questions: [] })),
        api.insights.getStudyInsights().catch(() => null),
      ]).then(([meData, entData, history, qData, insightData]) => {
        setInsights(insightData);
        if (meData) {
          setDepartments(meData.departments || []);
          setTrialUsage(meData.trialUsage || null);
        }
        setEntitlementStatus(entData);
        setExamHistory(history || []);
        setRecentQuestions(qData?.questions || []);
        setLoading(false);
      });
    }
  }, [user, authLoading, navigate]);

  const completedExams = examHistory.filter(
    (h) => h.status === "COMPLETED" || h.status === "TIMED_OUT",
  );
  const avgScore =
    completedExams.length > 0
      ? Math.round(
          completedExams.reduce(
            (acc, curr) =>
              acc + Number(typeof curr.percentage === "number" ? curr.percentage : curr.score || 0),
            0,
          ) / completedExams.length,
        )
      : 0;

  const used = trialUsage?.usedCount ?? 0;
  const limit = trialUsage?.quotaLimit ?? 5;
  const passMark = entitlementStatus?.passMarkPercentage ?? 50;
  const activePasses: Array<{ departmentId: string | null }> =
    entitlementStatus?.activeEntitlements ?? [];
  const isUnlocked = (departmentId: string) =>
    activePasses.some((p) => p.departmentId === null || p.departmentId === departmentId);
  const unlockedCount = departments.filter((d) => isUnlocked(d.id)).length;
  const hasPass = activePasses.length > 0;
  const withoutPass = used >= limit ? "Credits used" : "Free trial";

  return (
    <StudentShell>
      <ScrollReveal animation="fade-down" delay={50}>
        <PageHeader
          title={`Welcome back, ${user?.fullName || "Student"}`}
          description="Exit exam preparation & practice dashboard"
          action={
            <Link to="/exams" className={`${btn.brand} group shadow-xs`}>
              <FileText className="size-4" />
              <span>Start Exam</span>
            </Link>
          }
        />
      </ScrollReveal>

      {insights && user && (
        <div className="mb-6">
          <StudyCoach insights={insights} userId={user.id} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          {
            label: "Free Credits Used",
            value: `${used}/${limit}`,
            hint: used >= limit ? "Trial quota reached" : `${limit - used} free credits remaining`,
            icon: ListChecks,
          },
          {
            label: "Completed Exams",
            value: String(completedExams.length),
            hint: completedExams.length > 0 ? "Attempts recorded" : "No exams taken yet",
            icon: CheckCircle2,
          },
          {
            label: "Average Score",
            value: completedExams.length > 0 ? `${avgScore}%` : "—",
            hint: `Pass mark is ${passMark}%`,
            icon: Award,
          },
          {
            label: "Subscription Status",
            value: <StatusBadge status={hasPass ? "Active" : withoutPass} />,
            hint: hasPass
              ? `${unlockedCount} of ${departments.length} departments unlocked`
              : "Purchase package for full access",
            icon: CreditCard,
          },
        ].map((item, idx) => (
          <ScrollReveal key={item.label} animation="fade-up" delay={100 + idx * 80}>
            <Stat {...item} />
          </ScrollReveal>
        ))}
      </div>

      {/* Student Performance Trajectory & Assessment Analytics */}
      <ScrollReveal animation="fade-up" delay={220}>
        <div className="mt-6">
          <StudentAnalyticsChart examHistory={examHistory} passMark={passMark} />
        </div>
      </ScrollReveal>

      <ScrollReveal animation="fade-up" delay={280}>
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Section
            title="My Enrolled Departments"
            className="lg:col-span-1 shadow-xs transition-all hover:shadow-sm"
          >
            <div className="divide-y">
              {departments.length === 0 && (
                <p className="p-4 text-sm text-muted-foreground">No departments enrolled.</p>
              )}
              {departments.map((d: any) => (
                <div key={d.id} className="flex items-center justify-between px-4 py-3">
                  <div>
                    <div className="text-sm font-medium">{d.name}</div>
                    <div className="text-xs text-muted-foreground">{d.code}</div>
                  </div>
                  <StatusBadge status={isUnlocked(d.id) ? "Active" : withoutPass} />
                </div>
              ))}
            </div>
            <p className="border-t px-4 py-3 text-xs text-muted-foreground">
              {departments.length > 0 && unlockedCount === departments.length
                ? "All your departments are unlocked."
                : "A department unlocks once your Telebirr or CBE payment for it is approved."}
            </p>
          </Section>

          <Section
            title="Practice Questions"
            className="lg:col-span-2"
            action={
              <Link to="/practice" className="text-sm text-brand font-medium">
                Open Practice Arena →
              </Link>
            }
          >
            <ul className="divide-y">
              {recentQuestions.length === 0 ? (
                <li className="p-4 text-sm text-muted-foreground">No questions loaded yet.</li>
              ) : (
                recentQuestions.map((q, i) => (
                  <li key={q.id} className="flex items-start gap-4 px-4 py-3">
                    <span className="mt-0.5 text-xs font-medium text-muted-foreground">
                      Q{i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{q.body}</div>
                      <div className="text-xs text-muted-foreground">
                        {q.topic || "General"} · Difficulty: {q.difficulty}
                      </div>
                    </div>
                  </li>
                ))
              )}
            </ul>
          </Section>
        </div>
      </ScrollReveal>

      <ScrollReveal animation="fade-up" delay={350}>
        <div className="mt-6">
          <Section
            title="Recent Exam Attempts"
            action={
              <Link
                to="/results"
                search={{}}
                className="text-sm text-brand font-medium hover:underline"
              >
                View All Results →
              </Link>
            }
          >
            {examHistory.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No exam attempts recorded yet.</p>
            ) : (
              <table className="w-full">
                <tbody className="divide-y">
                  {examHistory.slice(0, 5).map((attempt) => (
                    <tr key={attempt.id} className="transition-colors hover:bg-muted/50">
                      <td className={td}>
                        {attempt.status === "IN_PROGRESS" ? (
                          <div className="font-medium">{attempt.examTitle}</div>
                        ) : (
                          <Link
                            to="/results"
                            search={{ attemptId: attempt.id }}
                            className="font-medium hover:text-brand hover:underline"
                          >
                            {attempt.examTitle}
                          </Link>
                        )}
                        <div className="text-xs text-muted-foreground">
                          {new Date(attempt.startedAt).toLocaleDateString()} · Status:{" "}
                          {attempt.status}
                        </div>
                      </td>
                      <td className={`${td} text-right font-semibold`}>
                        {attempt.status === "IN_PROGRESS"
                          ? "In Progress"
                          : typeof attempt.percentage === "number"
                            ? `${attempt.percentage}%`
                            : typeof attempt.score === "number"
                              ? `${attempt.score}%`
                              : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        </div>
      </ScrollReveal>
    </StudentShell>
  );
}

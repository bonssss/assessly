import { createFileRoute, Link } from "@tanstack/react-router";
import { Award, CheckCircle2, Flame, ListChecks, NotebookPen } from "lucide-react";
import { useEffect, useState } from "react";
import { StudentShell } from "@/components/StudentShell";
import { PageHeader, Section, Stat, btn } from "@/components/ui-kit";
import { api } from "@/lib/api";
import type { DepartmentInsights, StudyInsights, TopicMastery } from "@/lib/api/insights.api";
import { achievements } from "@/lib/study-plan";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/progress")({
  head: () => ({
    meta: [
      { title: "My Progress — Assessly" },
      { name: "description", content: "Exam readiness, topic mastery and study streak." },
    ],
  }),
  component: ProgressComponent,
});

const LEVELS: Record<TopicMastery["level"], { label: string; text: string; bar: string }> = {
  new: {
    label: "Not enough answers",
    text: "text-muted-foreground",
    bar: "bg-muted-foreground/40",
  },
  weak: { label: "Weak", text: "text-destructive", bar: "bg-destructive" },
  improving: { label: "Improving", text: "text-warning", bar: "bg-warning" },
  strong: { label: "Strong", text: "text-success", bar: "bg-success" },
};

const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function ReadinessRing({ score }: { score: number | null }) {
  return (
    <svg
      viewBox="0 0 120 120"
      className="size-32 shrink-0"
      role="img"
      aria-label={score === null ? "No readiness score yet" : `Readiness ${score}%`}
    >
      <circle cx="60" cy="60" r={RADIUS} fill="none" strokeWidth="10" className="stroke-muted" />
      {score !== null && score > 0 && (
        <circle
          cx="60"
          cy="60"
          r={RADIUS}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          transform="rotate(-90 60 60)"
          className="stroke-brand"
        />
      )}
      <text x="60" y="68" textAnchor="middle" className="fill-foreground text-2xl font-semibold">
        {score === null ? "—" : `${score}%`}
      </text>
    </svg>
  );
}

function DepartmentProgress({ department, readiness, topics }: DepartmentInsights) {
  return (
    <Section title={department.name}>
      <div className="flex flex-wrap items-center gap-6 border-b p-4">
        <ReadinessRing score={readiness.score} />
        <div className="min-w-0 flex-1 text-sm">
          <h3 className="font-semibold">Exam readiness</h3>
          {readiness.score === null ? (
            <p className="mt-1 text-muted-foreground">
              Answer {readiness.answersNeeded} more{" "}
              {readiness.answersNeeded === 1 ? "question" : "questions"} to see your score.
            </p>
          ) : (
            <p className="mt-1 text-muted-foreground">
              Topic mastery {readiness.topicScore}% (counts 60%) and recent exams{" "}
              {readiness.examScore === null ? "not taken yet" : `${readiness.examScore}%`} (counts
              40%).
            </p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            A study guide based on your answers here, not a prediction of your exit exam result.
          </p>
        </div>
      </div>
      {topics.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">
          This department has no practice questions yet.
        </p>
      ) : (
        <ul className="divide-y">
          {topics.map((topic) => {
            const level = LEVELS[topic.level];
            return (
              <li
                key={topic.topic}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
              >
                <div className="w-full sm:w-52">
                  <div className="text-sm font-medium">{topic.topic}</div>
                  <div className="text-xs text-muted-foreground">
                    {topic.answered} answered · {topic.questionCount} in the bank
                  </div>
                </div>
                <div className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-muted">
                  <div className={cn("h-full", level.bar)} style={{ width: `${topic.mastery}%` }} />
                </div>
                <span className={cn("w-36 text-xs font-medium", level.text)}>
                  {topic.level !== "new" && `${topic.mastery}% · `}
                  {level.label}
                </span>
                <Link
                  to="/practice"
                  search={{ departmentId: department.id, topic: topic.topic }}
                  className={`${btn.outline} px-3 py-1 text-xs`}
                >
                  Practise
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

const shade = (count: number) => {
  if (count === 0) return "bg-muted";
  if (count < 5) return "bg-brand/30";
  if (count < 15) return "bg-brand/60";
  return "bg-brand";
};

function ActivityMap({ activity }: { activity: StudyInsights["activity"] }) {
  const activeDays = activity.days.filter((day) => day.count > 0).length;
  return (
    <Section title="Last 12 Weeks">
      <div className="p-4">
        <div
          role="img"
          aria-label={`Studied on ${activeDays} of the last ${activity.days.length} days`}
          className="grid grid-flow-col grid-rows-7 justify-start gap-1"
        >
          {activity.days.map((day) => (
            <span
              key={day.date}
              title={`${day.date}: ${day.count} answered`}
              className={cn("size-3.5 rounded-sm", shade(day.count))}
            />
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Studied on {activeDays} of {activity.days.length} days. Longest streak:{" "}
          {activity.longestStreak} {activity.longestStreak === 1 ? "day" : "days"}.
        </p>
      </div>
    </Section>
  );
}

function ProgressComponent() {
  const [insights, setInsights] = useState<StudyInsights | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setError(null);
    api.insights
      .getStudyInsights()
      .then(setInsights)
      .catch((err) => setError(err.message || "Your progress could not be loaded"));
  };
  useEffect(load, []);

  const accuracy = insights?.totals.answered
    ? `${Math.round((insights.totals.correct / insights.totals.answered) * 100)}%`
    : "—";

  return (
    <StudentShell>
      <PageHeader
        title="My Progress"
        description="How ready you are, topic by topic, from every question you have answered."
      />
      {error && (
        <div className="rounded-lg border p-6 text-center text-sm">
          <p className="mb-3 text-muted-foreground">{error}</p>
          <button onClick={load} className={btn.outline}>
            Try again
          </button>
        </div>
      )}
      {!insights && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {insights && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat
              label="Study Streak"
              value={`${insights.activity.currentStreak} ${insights.activity.currentStreak === 1 ? "day" : "days"}`}
              hint={`${insights.activity.answeredToday} answered today`}
              icon={Flame}
            />
            <Stat
              label="Questions Answered"
              value={insights.totals.answered}
              hint={`${insights.totals.examsTaken} exams finished`}
              icon={ListChecks}
            />
            <Stat label="Accuracy" value={accuracy} hint="Correct answers" icon={CheckCircle2} />
            <Stat
              label="Mistakes Mastered"
              value={insights.totals.mistakesMastered}
              hint={`${insights.totals.reviewsDue} due for review`}
              icon={NotebookPen}
            />
          </div>

          {insights.departments.length === 0 && (
            <p className="text-sm text-muted-foreground">
              You are not enrolled in a department yet.
            </p>
          )}
          {insights.departments.map((item) => (
            <DepartmentProgress key={item.department.id} {...item} />
          ))}

          <div className="grid gap-6 lg:grid-cols-[auto_1fr]">
            <ActivityMap activity={insights.activity} />
            <Section title="Achievements">
              <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
                {achievements(insights).map((item) => {
                  const earned = item.current >= item.goal;
                  return (
                    <li
                      key={item.id}
                      className={cn(
                        "flex items-center gap-3 rounded-lg border p-3",
                        !earned && "opacity-60",
                      )}
                    >
                      <Award
                        className={cn(
                          "size-6 shrink-0",
                          earned ? "text-warning" : "text-muted-foreground",
                        )}
                      />
                      <div>
                        <div className="text-sm font-medium">{item.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {earned
                            ? `${item.detail}: done`
                            : `${item.detail} (${item.current}/${item.goal})`}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Section>
          </div>
        </div>
      )}
    </StudentShell>
  );
}

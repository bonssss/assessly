import { Link } from "@tanstack/react-router";
import { ArrowRight, CalendarDays, Flame, Target } from "lucide-react";
import { useState } from "react";
import { Section, input } from "@/components/ui-kit";
import type { StudyInsights } from "@/lib/api/insights.api";
import { DAILY_GOAL, daysUntil, studyPlan } from "@/lib/study-plan";

const examDateKey = (userId: string) => `assessly_exam_date_${userId}`;

function ExamCountdown({ userId }: { userId: string }) {
  const [date, setDate] = useState(() => localStorage.getItem(examDateKey(userId)) ?? "");
  const days = date ? daysUntil(date) : null;

  const change = (value: string) => {
    setDate(value);
    if (value) localStorage.setItem(examDateKey(userId), value);
    else localStorage.removeItem(examDateKey(userId));
  };

  let message = "When is your exit exam?";
  if (days !== null && days > 1) message = `${days} days to your exam`;
  else if (days === 1) message = "Your exam is tomorrow";
  else if (days === 0) message = "Your exam is today. Good luck!";
  else if (days !== null) message = "Your exam date has passed";

  return (
    <div>
      <div className="flex items-center gap-2 text-sm font-semibold">
        <CalendarDays className="size-4 text-brand" /> {message}
      </div>
      <input
        type="date"
        aria-label="Exit exam date"
        value={date}
        onChange={(e) => change(e.target.value)}
        className={`${input} mt-2 py-1.5 text-xs`}
      />
    </div>
  );
}

/** What to study today, the daily goal, the streak and the exam countdown. */
export function StudyCoach({ insights, userId }: { insights: StudyInsights; userId: string }) {
  const steps = studyPlan(insights);
  const { answeredToday, currentStreak } = insights.activity;
  const goalPercent = Math.min(100, Math.round((answeredToday / DAILY_GOAL) * 100));

  return (
    <Section
      title="Today's Study Plan"
      action={
        <Link to="/progress" className="text-sm font-medium text-brand">
          My Progress →
        </Link>
      }
    >
      <div className="grid lg:grid-cols-[2fr_1fr]">
        <ul className="divide-y">
          {steps.length === 0 && (
            <li className="p-4 text-sm text-muted-foreground">
              You are on top of everything. Take another mock exam to stay sharp.
            </li>
          )}
          {steps.map((step) => (
            <li key={step.id}>
              <Link
                to={step.to}
                search={(step.search ?? {}) as never}
                className="group flex items-center justify-between gap-4 px-4 py-3 hover:bg-muted/50"
              >
                <span>
                  <span className="block text-sm font-medium">{step.title}</span>
                  <span className="text-xs text-muted-foreground">{step.detail}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-brand" />
              </Link>
            </li>
          ))}
        </ul>
        <div className="space-y-5 border-t p-4 lg:border-l lg:border-t-0">
          <div>
            <div className="flex items-center justify-between text-sm font-semibold">
              <span className="flex items-center gap-2">
                <Target className="size-4 text-brand" /> Daily goal
              </span>
              <span>
                {answeredToday}/{DAILY_GOAL}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Daily goal"
              aria-valuenow={goalPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full bg-success" style={{ width: `${goalPercent}%` }} />
            </div>
          </div>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Flame
              className={`size-4 ${currentStreak > 0 ? "text-warning" : "text-muted-foreground"}`}
            />
            {currentStreak > 0
              ? `${currentStreak}-day streak`
              : "Answer a question to start a streak"}
          </div>
          <ExamCountdown userId={userId} />
        </div>
      </div>
    </Section>
  );
}

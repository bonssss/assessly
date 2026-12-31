/** Calculations behind the study features. Pure functions, so they need no database. */

export const DAY_MS = 24 * 60 * 60 * 1000;
/** Answers needed in a department before a readiness score means anything. */
export const MIN_ANSWERS_FOR_READINESS = 10;
/** Correct reviews in a row that take a mistake out of the notebook. */
export const REVIEWS_TO_MASTER = 3;
export const ACTIVITY_DAYS = 84;

const REVIEW_GAPS_DAYS = [0, 1, 3];
const MASTERY_HALF_LIFE_DAYS = 30;
const MIN_ANSWERS_FOR_LEVEL = 3;
const TOPIC_WEIGHT = 0.6;
/** Days start at midnight in Ethiopia (UTC+3, no daylight saving). */
const LOCAL_OFFSET_MS = 3 * 60 * 60 * 1000;

export interface AnswerRecord {
  questionId: string;
  isCorrect: boolean;
  at: Date;
}

export const localDay = (at: Date): string =>
  new Date(at.getTime() + LOCAL_OFFSET_MS).toISOString().slice(0, 10);

export type TopicLevel = "new" | "weak" | "improving" | "strong";

export interface TopicMastery {
  topic: string;
  questionCount: number;
  answered: number;
  mastery: number;
  level: TopicLevel;
}

/** Recent answers count more, and a few lucky answers do not make a topic look mastered. */
export function topicMastery(
  topic: string,
  questionCount: number,
  answers: AnswerRecord[],
  now: Date
): TopicMastery {
  let weight = 0;
  let correctWeight = 0;
  for (const answer of answers) {
    const ageDays = Math.max(0, now.getTime() - answer.at.getTime()) / DAY_MS;
    const answerWeight = 0.5 ** (ageDays / MASTERY_HALF_LIFE_DAYS);
    weight += answerWeight;
    if (answer.isCorrect) correctWeight += answerWeight;
  }
  const mastery =
    answers.length === 0 ? 0 : Math.round(((correctWeight + 1) / (weight + 2)) * 100);

  let level: TopicLevel = "strong";
  if (answers.length < MIN_ANSWERS_FOR_LEVEL) level = "new";
  else if (mastery < 50) level = "weak";
  else if (mastery < 75) level = "improving";

  return { topic, questionCount, answered: answers.length, mastery, level };
}

export interface Readiness {
  score: number | null;
  topicScore: number;
  examScore: number | null;
  answersNeeded: number;
}

/** 60% topic mastery across the whole question bank, 40% average of the last three exams. */
export function readiness(topics: TopicMastery[], recentExamPercentages: number[]): Readiness {
  const answered = topics.reduce((sum, topic) => sum + topic.answered, 0);
  const bankSize = topics.reduce((sum, topic) => sum + topic.questionCount, 0);
  const topicScore =
    bankSize === 0
      ? 0
      : topics.reduce((sum, topic) => sum + topic.mastery * topic.questionCount, 0) / bankSize;
  const exams = recentExamPercentages.slice(0, 3);
  const examScore =
    exams.length === 0 ? null : exams.reduce((sum, value) => sum + value, 0) / exams.length;
  const answersNeeded = Math.max(0, MIN_ANSWERS_FOR_READINESS - answered);
  // Without an exam the exam part counts as zero, so taking one is always worth it
  const score = topicScore * TOPIC_WEIGHT + (examScore ?? 0) * (1 - TOPIC_WEIGHT);

  return {
    score: answersNeeded > 0 ? null : Math.round(score),
    topicScore: Math.round(topicScore),
    examScore: examScore === null ? null : Math.round(examScore),
    answersNeeded,
  };
}

export interface ReviewState {
  questionId: string;
  correctReviews: number;
  mastered: boolean;
  dueAt: Date;
}

/**
 * Follows each question a student has got wrong. A correct answer only counts once the review
 * is due, so repeating a question straight away does not master it. A new mistake starts over.
 * Answers must be in time order.
 */
export function reviewStates(answers: AnswerRecord[]): ReviewState[] {
  const states = new Map<string, ReviewState>();
  for (const { questionId, isCorrect, at } of answers) {
    if (!isCorrect) {
      states.set(questionId, { questionId, correctReviews: 0, mastered: false, dueAt: at });
      continue;
    }
    const state = states.get(questionId);
    if (!state || state.mastered || at < state.dueAt) continue;
    state.correctReviews += 1;
    state.mastered = state.correctReviews >= REVIEWS_TO_MASTER;
    const gapDays = REVIEW_GAPS_DAYS[state.correctReviews] ?? 0;
    state.dueAt = new Date(at.getTime() + gapDays * DAY_MS);
  }
  return [...states.values()];
}

export interface StudyActivity {
  currentStreak: number;
  longestStreak: number;
  answeredToday: number;
  days: Array<{ date: string; count: number }>;
}

export function studyActivity(answerTimes: Date[], now: Date): StudyActivity {
  const counts = new Map<string, number>();
  for (const at of answerTimes) counts.set(localDay(at), (counts.get(localDay(at)) ?? 0) + 1);

  const daysAgo = (days: number) => localDay(new Date(now.getTime() - days * DAY_MS));

  // A streak is still alive if the student has not studied yet today
  let currentStreak = 0;
  for (let day = counts.has(daysAgo(0)) ? 0 : 1; counts.has(daysAgo(day)); day++) currentStreak++;

  let longestStreak = 0;
  let run = 0;
  let previous: number | null = null;
  for (const date of [...counts.keys()].sort()) {
    const time = Date.parse(date);
    run = previous !== null && time - previous === DAY_MS ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    previous = time;
  }

  return {
    currentStreak,
    longestStreak,
    answeredToday: counts.get(daysAgo(0)) ?? 0,
    days: Array.from({ length: ACTIVITY_DAYS }, (_, index) => {
      const date = daysAgo(ACTIVITY_DAYS - 1 - index);
      return { date, count: counts.get(date) ?? 0 };
    }),
  };
}

export interface OptionPicks {
  optionText: string;
  isCorrect: boolean;
  picks: number;
}

export type QuestionFlag = "CHECK_ANSWER_KEY" | "VERY_HARD" | "VERY_EASY";
export const MIN_ANSWERS_FOR_FLAG = 5;

/** Points out questions worth a second look from how students answered them. */
export function questionFlag(options: OptionPicks[]): QuestionFlag | null {
  const total = options.reduce((sum, option) => sum + option.picks, 0);
  if (total < MIN_ANSWERS_FOR_FLAG) return null;
  const correct = options.find((option) => option.isCorrect)?.picks ?? 0;
  const topWrong = Math.max(0, ...options.filter((o) => !o.isCorrect).map((o) => o.picks));
  // Most students agreeing on one "wrong" option often means the key is wrong
  if (topWrong > correct && topWrong / total >= 0.5) return "CHECK_ANSWER_KEY";
  if (correct / total < 0.3) return "VERY_HARD";
  if (correct / total > 0.95) return "VERY_EASY";
  return null;
}

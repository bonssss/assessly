import {
  BookOpen,
  CreditCard,
  FileText,
  History,
  LayoutDashboard,
  ListChecks,
  NotebookPen,
  TrendingUp,
  User,
} from "lucide-react";
import type { ReactNode } from "react";
import { AppShell, type NavItem } from "./AppShell";

const nav: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/exams", label: "My Exams", icon: FileText },
  { to: "/practice", label: "Practice Questions", icon: ListChecks },
  { to: "/mistakes", label: "Mistakes Notebook", icon: NotebookPen },
  { to: "/progress", label: "My Progress", icon: TrendingUp },
  { to: "/results", label: "Past Results", icon: History },
  { to: "/resources", label: "Resources", icon: BookOpen },
  { to: "/payments", label: "Payments", icon: CreditCard },
  { to: "/profile", label: "Profile", icon: User },
];

export function StudentShell({ children }: { children: ReactNode }) {
  return <AppShell nav={nav}>{children}</AppShell>;
}

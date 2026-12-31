import { useNavigate } from "@tanstack/react-router";
import { BookOpen, FileText, Search } from "lucide-react";
import { useEffect, useState } from "react";
import type { NavItem } from "./AppShell";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { api } from "@/lib/api";

interface Found {
  id: string;
  title: string;
}

/** Jumps to any page, and for students also to exams and resources. Opens with Ctrl+K or ⌘K. */
export function QuickSearch({ nav, isStudent }: { nav: NavItem[]; isStudent: boolean }) {
  const [open, setOpen] = useState(false);
  const [exams, setExams] = useState<Found[]>([]);
  const [resources, setResources] = useState<Found[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setOpen((current) => !current);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open || !isStudent) return;
    // The page links still work if either list fails to load
    api.exams
      .listAll()
      .then(setExams)
      .catch(() => {});
    api.resources
      .listAll()
      .then(setResources)
      .catch(() => {});
  }, [open, isStudent]);

  const go = (move: () => void) => {
    setOpen(false);
    move();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search"
        className="flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground sm:w-full sm:max-w-sm sm:rounded-md sm:border sm:bg-background sm:px-3 sm:py-1.5"
      >
        <Search className="size-4" />
        <span className="hidden sm:inline">Search…</span>
        <kbd className="ml-auto hidden rounded border bg-muted px-1.5 text-[10px] sm:inline">
          Ctrl K
        </kbd>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder={isStudent ? "Search pages, exams, resources…" : "Go to…"} />
        <CommandList>
          <CommandEmpty>Nothing found.</CommandEmpty>
          <CommandGroup heading="Pages">
            {nav.map((item) => (
              <CommandItem
                key={item.label}
                onSelect={() => go(() => navigate({ to: item.to, params: item.params as never }))}
              >
                <item.icon /> {item.label}
              </CommandItem>
            ))}
          </CommandGroup>
          {exams.length > 0 && (
            <CommandGroup heading="Exams">
              {exams.map((exam) => (
                <CommandItem
                  key={exam.id}
                  value={`${exam.title} ${exam.id}`}
                  onSelect={() => go(() => navigate({ to: "/exams", search: { q: exam.title } }))}
                >
                  <FileText /> {exam.title}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {resources.length > 0 && (
            <CommandGroup heading="Resources">
              {resources.map((resource) => (
                <CommandItem
                  key={resource.id}
                  value={`${resource.title} ${resource.id}`}
                  onSelect={() =>
                    go(() => navigate({ to: "/resources", search: { q: resource.title } }))
                  }
                >
                  <BookOpen /> {resource.title}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>
    </>
  );
}

import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import type { NotificationItem } from "@/lib/api/notifications.api";
import { cn } from "@/lib/utils";

const REFRESH_MS = 60_000;

const TARGETS = {
  payments: { to: "/payments" },
  exams: { to: "/exams" },
  resources: { to: "/resources" },
  "admin-payments": { to: "/admin/$section", params: { section: "payments" } },
} as const;

/** The bell is mounted again on every page, so the last answer is reused for a minute. */
let cache: { userId: string; at: number; items: NotificationItem[] } | null = null;

const seenKey = (userId: string) => `assessly_notifications_seen_${userId}`;

export function NotificationBell({ userId }: { userId: string }) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    try {
      setSeen(JSON.parse(localStorage.getItem(seenKey(userId)) ?? "[]"));
    } catch {
      setSeen([]);
    }
    if (cache?.userId === userId && Date.now() - cache.at < REFRESH_MS) {
      setItems(cache.items);
      return;
    }
    api.notifications
      .list()
      .then((list) => {
        cache = { userId, at: Date.now(), items: list };
        if (active) setItems(list);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const unread = items.filter((item) => !seen.includes(item.id));

  const markSeen = (open: boolean) => {
    // Marked on closing, so new items stay highlighted while the list is open
    if (open) return;
    const ids = items.map((item) => item.id);
    localStorage.setItem(seenKey(userId), JSON.stringify(ids));
    setSeen(ids);
  };

  return (
    <Popover onOpenChange={markSeen}>
      <PopoverTrigger
        aria-label={unread.length > 0 ? `Notifications, ${unread.length} new` : "Notifications"}
        className="relative text-muted-foreground hover:text-foreground"
      >
        <Bell className="size-5" />
        {unread.length > 0 && (
          <span className="absolute -right-1.5 -top-1.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white">
            {unread.length}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">Notifications</h2>
        {items.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            {failed ? "Notifications could not be loaded." : "Nothing new right now."}
          </p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {items.map((item) => (
              <li key={item.id}>
                <Link
                  {...TARGETS[item.target]}
                  className={cn(
                    "block px-4 py-3 text-sm hover:bg-muted",
                    !seen.includes(item.id) && "bg-accent/50",
                  )}
                >
                  <div className="font-medium">{item.title}</div>
                  <div className="text-xs text-muted-foreground">{item.body}</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {new Date(item.createdAt).toLocaleDateString()}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

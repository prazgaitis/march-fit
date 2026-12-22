"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  Bell,
  Trophy,
  Zap,
  User,
  MessageSquare,
  Bug,
} from "lucide-react";

import { NotificationBadge } from "./notification-badge";
import { cn } from "@/lib/utils";

interface DashboardNavProps {
  challengeId: string;
  currentUserId: string;
  collapsed?: boolean;
}

export const navItems = [
  {
    label: "Home",
    icon: Home,
    href: (challengeId: string) => `/challenges/${challengeId}/dashboard`,
  },
  {
    label: "Notifications",
    icon: Bell,
    href: (challengeId: string) => `/challenges/${challengeId}/notifications`,
  },
  {
    label: "Leaderboard",
    icon: Trophy,
    href: (challengeId: string) => `/challenges/${challengeId}/leaderboard`,
  },
  {
    label: "Forum",
    icon: MessageSquare,
    href: (challengeId: string) => `/challenges/${challengeId}/forum`,
  },
  {
    label: "Feedback",
    icon: Bug,
    href: (challengeId: string) => `/challenges/${challengeId}/feedback`,
  },
  {
    label: "Earning Points",
    icon: Zap,
    href: (challengeId: string) => `/challenges/${challengeId}/activity-types`,
  },
  {
    label: "Profile",
    icon: User,
    href: (challengeId: string, userId: string) =>
      `/challenges/${challengeId}/users/${userId}`,
  },
];

export function DashboardNav({ challengeId, currentUserId, collapsed }: DashboardNavProps) {
  const pathname = usePathname();
  // Feedback is about the site rather than the challenge, so it goes last.
  const items = [
    ...navItems.filter((item) => item.label !== "Feedback"),
    ...navItems.filter((item) => item.label === "Feedback"),
  ];

  return (
    <nav className="flex flex-col gap-0.5">
      {items.map((item) => {
        const href = item.href(challengeId, currentUserId);
        const isActive = pathname === href;

        return (
          <Link
            key={item.label}
            href={href}
            title={collapsed ? item.label : undefined}
            aria-label={collapsed ? item.label : undefined}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex h-11 items-center rounded-lg text-[15px] transition-colors",
              collapsed ? "w-11 justify-center" : "gap-3 px-3",
              isActive
                ? "bg-zinc-900 font-semibold text-white"
                : "text-zinc-400 hover:bg-zinc-900 hover:text-white",
            )}
          >
            <span className="relative">
              <item.icon className="h-5 w-5" />
              {item.label === "Notifications" && <NotificationBadge userId={currentUserId} />}
            </span>
            {!collapsed && item.label}
          </Link>
        );
      })}
    </nav>
  );
}

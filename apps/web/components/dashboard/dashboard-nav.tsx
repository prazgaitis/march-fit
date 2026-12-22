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
  const primaryItems = navItems.filter((item) => item.label !== "Feedback");
  const secondaryItems = navItems.filter((item) => item.label === "Feedback");

  const renderLink = (item: (typeof navItems)[number]) => {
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
          "flex h-10 items-center rounded-xl text-sm transition-colors",
          collapsed ? "w-10 justify-center" : "gap-3 px-3",
          isActive
            ? "bg-[#192030] font-medium text-[#F7F4F0] shadow-[inset_0_1px_0_rgba(247,244,240,0.08)]"
            : "text-[#9BA7BE] hover:bg-[#F7F4F0]/[0.05] hover:text-[#F7F4F0]",
        )}
      >
        <span className="relative">
          <item.icon className="h-[18px] w-[18px]" strokeWidth={isActive ? 2 : 1.75} />
          {item.label === "Notifications" && <NotificationBadge userId={currentUserId} />}
        </span>
        {!collapsed && item.label}
      </Link>
    );
  };

  return (
    <nav className="flex flex-col gap-0.5">
      {primaryItems.map(renderLink)}
      <div className="my-2 border-t border-[#F7F4F0]/[0.08]" />
      {secondaryItems.map(renderLink)}
    </nav>
  );
}

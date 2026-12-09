"use client";

import Link from "next/link";
import {
  Bell,
  BookOpen,
  CalendarDays,
  CircleHelp,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  Menu,
  Moon,
  PanelLeftClose,
  Route,
  Shield,
  SlidersHorizontal,
  Sun,
  UserRound,
  X,
  Bookmark,
} from "lucide-react";
import { ReactNode, useState } from "react";
import { User } from "@/lib/api";
import { useSitePreferences } from "@/lib/site-preferences";

type RouteItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
};

const candidateRoutes: RouteItem[] = [
  { href: "/workspace/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/workspace/chat", label: "AI conversation", icon: MessageCircle },
  { href: "/workspace/programmes", label: "Programmes", icon: BookOpen },
  { href: "/workspace/shortlist", label: "Shortlist", icon: Bookmark },
  { href: "/workspace/journey", label: "My journey", icon: Route },
  { href: "/workspace/appointments", label: "Appointments", icon: CalendarDays },
  { href: "/workspace/documents", label: "Documents", icon: FileText },
  { href: "/workspace/notifications", label: "Notifications", icon: Bell },
  { href: "/workspace/help", label: "Help", icon: CircleHelp },
];

const profileRoutes: RouteItem[] = [
  { href: "/workspace/profile/personal", label: "Personal", icon: UserRound },
  { href: "/workspace/profile/academic", label: "Academic", icon: GraduationCap },
  { href: "/workspace/profile/preferences", label: "Preferences", icon: SlidersHorizontal },
  { href: "/workspace/profile/privacy", label: "Privacy", icon: Shield },
];

function routeItems(user: User): RouteItem[] {
  if (user.role === "candidate") return candidateRoutes;
  const staffRoutes: RouteItem[] = [
    candidateRoutes[0],
    { href: "/workspace/candidates", label: "Candidates", icon: UserRound },
    candidateRoutes[2],
  ];
  if (user.role === "admin") {
    staffRoutes.push({ href: "/workspace/admin-inquiries", label: "Public requests", icon: Bell });
    staffRoutes.push({ href: "/workspace/knowledge", label: "Knowledge sources", icon: FileText });
  }
  return staffRoutes;
}

function routeIsActive(pathname: string, href: string) {
  return pathname === href || (href !== "/workspace/overview" && pathname.startsWith(`${href}/`));
}

export function WorkspaceChrome({
  pathname,
  user,
  notificationCount,
  onSignOut,
  children,
}: {
  pathname: string;
  user: User;
  notificationCount: number;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const { language, setLanguage, theme, toggleTheme } = useSitePreferences();
  const routes = routeItems(user);
  const currentLabel = [...routes, ...profileRoutes].find((item) => routeIsActive(pathname, item.href))?.label ?? "Overview";
  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();

  function renderRoute(item: RouteItem) {
    const Icon = item.icon;
    const active = routeIsActive(pathname, item.href);
    return (
      <Link
        key={item.href}
        className={`workspace-side-link${active ? " is-active" : ""}`}
        href={item.href}
        aria-current={active ? "page" : undefined}
        aria-label={item.label}
        title={item.label}
        onClick={() => setMobileOpen(false)}
      >
        <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
        <span>{item.label}</span>
      </Link>
    );
  }

  return (
    <div className={`workspace-layout${collapsed ? " sidebar-collapsed" : ""}${mobileOpen ? " mobile-nav-open" : ""}`}>
      {mobileOpen && (
        <button
          className="workspace-drawer-scrim"
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside className="workspace-sidebar" aria-label="Workspace sidebar">
        <Link className="workspace-side-brand" href="/workspace/overview" aria-label="SmartCampus overview">
          <span className="workspace-side-monogram">N</span>
          <span className="workspace-side-brand-copy"><strong>SmartCampus</strong><small>NAU · ORIENTATION</small></span>
        </Link>
        <nav className="workspace-side-nav" aria-label="Workspace pages">
          <span className="workspace-side-caption">Workspace</span>
          {routes.map(renderRoute)}
          {user.role === "candidate" && (
            <>
              <span className="workspace-side-caption">Your profile</span>
              {profileRoutes.map(renderRoute)}
            </>
          )}
        </nav>
        <div className="workspace-sidebar-footer">
          <span>Admissions decisions stay with your institution.</span>
          <button
            type="button"
            className="workspace-collapse-button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-pressed={collapsed}
            onClick={() => setCollapsed((value) => !value)}
          >
            <PanelLeftClose size={20} strokeWidth={1.75} aria-hidden="true" />
            <span>{collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
          </button>
        </div>
      </aside>

      <section className="workspace-main">
        <header className="workspace-topbar">
          <div className="workspace-breadcrumb">
            <button
              type="button"
              className="workspace-mobile-menu"
              aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((value) => !value)}
            >
              {mobileOpen ? <X size={20} strokeWidth={1.75} /> : <Menu size={20} strokeWidth={1.75} />}
            </button>
            <span>Workspace</span><span aria-hidden="true">/</span><strong>{currentLabel}</strong>
          </div>
          <div className="workspace-topbar-actions">
            <button
              className="workspace-tool-button"
              type="button"
              onClick={() => setLanguage(language === "fr" ? "en" : "fr")}
              aria-label={language === "fr" ? "Switch to English" : "Passer en français"}
              title={language === "fr" ? "Switch to English" : "Passer en français"}
            >
              <span>{language.toUpperCase()}</span>
            </button>
            <button
              className="workspace-tool-button"
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "light" ? "Activate dark mode" : "Activate light mode"}
              aria-pressed={theme === "dark"}
              title={theme === "light" ? "Dark mode" : "Light mode"}
            >
              {theme === "light" ? <Moon size={20} strokeWidth={1.75} /> : <Sun size={20} strokeWidth={1.75} />}
            </button>
            <Link
              className="workspace-tool-button workspace-notification-link"
              href="/workspace/notifications"
              aria-label={`Notifications${notificationCount ? `, ${notificationCount} updates` : ""}`}
              title="Notifications"
            >
              <Bell size={20} strokeWidth={1.75} />
              {notificationCount > 0 && <span className="workspace-notification-count">{notificationCount > 9 ? "9+" : notificationCount}</span>}
            </Link>
            <details className="workspace-user-menu" open={profileOpen} onToggle={(event) => setProfileOpen(event.currentTarget.open)}>
              <summary aria-label="Open account menu">
                <span className="workspace-user-avatar">{initials}</span>
                <span className="workspace-user-name">{user.name}</span>
              </summary>
              <div className="workspace-user-popover">
                <strong>{user.name}</strong><small>{user.email}</small>
                {user.role === "candidate" && <Link href="/workspace/profile/personal" onClick={() => setProfileOpen(false)}>Your profile</Link>}
                <button type="button" onClick={onSignOut}><LogOut size={18} strokeWidth={1.75} />Sign out</button>
              </div>
            </details>
          </div>
        </header>
        <div className="workspace-route-content">{children}</div>
      </section>
    </div>
  );
}

"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { LogOut, Menu, Moon, Sun, X } from "lucide-react";
import { User, roleLabel } from "@/lib/api";
import { useSitePreferences } from "@/lib/site-preferences";

export type WorkspaceNavigationItem = {
  id: string;
  label: string;
  active?: boolean;
  href?: string;
  onClick?: () => void;
};

type WorkspaceHeaderAction = {
  label: string;
  href?: string;
  onClick?: () => void;
};

export function WorkspaceHeader({
  navigation = [],
  user,
  action,
  onSignOut,
  className = "",
}: {
  navigation?: WorkspaceNavigationItem[];
  user?: User | null;
  action?: WorkspaceHeaderAction;
  onSignOut?: () => void;
  className?: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { theme, toggleTheme } = useSitePreferences();
  const userInitials = user?.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();

  function renderNavigationItem(item: WorkspaceNavigationItem) {
    const className = `workspace-nav-item${item.active ? " active" : ""}`;
    if (item.href) {
      return (
        <Link
          key={item.id}
          className={className}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          onClick={() => setMenuOpen(false)}
        >
          {item.label}
        </Link>
      );
    }
    return (
      <button
        key={item.id}
        className={className}
        type="button"
        aria-current={item.active ? "page" : undefined}
        onClick={() => {
          item.onClick?.();
          setMenuOpen(false);
        }}
      >
        {item.label}
      </button>
    );
  }

  const primaryAction = action
    ? action.href
      ? <Link className="workspace-header-action" href={action.href}>{action.label}</Link>
      : <button className="workspace-header-action" type="button" onClick={action.onClick}>{action.label}</button>
    : null;

  return (
    <header className={`workspace-header ${className}`.trim()}>
      <Link className="workspace-brand" href="/" aria-label="NAU SmartCampus AI home">
        <span className="workspace-brand-logo">
          <Image src="/images/brand/naulogo.webp" alt="" width={148} height={80} priority />
        </span>
        <span className="workspace-brand-copy">
          <strong>NAU</strong>
          <small>SMARTCAMPUS AI</small>
        </span>
      </Link>

      {navigation.length > 0 && (
        <nav
          id="workspace-navigation"
          className={`workspace-navigation${menuOpen ? " is-open" : ""}`}
          aria-label="Workspace navigation"
        >
          {navigation.map(renderNavigationItem)}
        </nav>
      )}

      <div className="workspace-header-controls">
        {user && (
          <div className="workspace-account">
            <span className="workspace-avatar" aria-hidden="true">{userInitials}</span>
            <span className="workspace-account-copy">
              <strong>{user.name}</strong>
              <small>{roleLabel(user.role)}</small>
            </span>
          </div>
        )}
        <button
          className="workspace-theme-toggle"
          type="button"
          aria-label={theme === "light" ? "Activate dark theme" : "Activate light theme"}
          aria-pressed={theme === "dark"}
          onClick={toggleTheme}
        >
          {theme === "light" ? <Moon size={17} aria-hidden="true" /> : <Sun size={17} aria-hidden="true" />}
        </button>
        {primaryAction}
        {onSignOut && (
          <button className="workspace-signout" type="button" onClick={onSignOut}>
            <LogOut size={15} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        )}
        {!user && !action && (
          <Link className="workspace-header-action" href="/workspace">Sign in</Link>
        )}
        {navigation.length > 0 && (
          <button
            className="workspace-menu-toggle"
            type="button"
            aria-expanded={menuOpen}
            aria-controls="workspace-navigation"
            aria-label={menuOpen ? "Close workspace navigation" : "Open workspace navigation"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
          </button>
        )}
      </div>
    </header>
  );
}

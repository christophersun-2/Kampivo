"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
} from "@floating-ui/react";
import { logoutAction } from "@/app/actions/auth";
import {
  BellIcon,
  ChevronDownIcon,
  GridIcon,
  HeartIcon,
  LogOutIcon,
  MessageIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  UserIcon,
} from "@/components/icons";

export type HeaderUser = {
  id: string;
  fullName: string;
  email: string;
  role: "BUYER" | "SELLER" | "BOTH" | "ADMIN";
  adminRole: string | null;
  avatarKey: string | null;
  verified: boolean;
};

const NAV = [
  { href: "/", label: "Browse", match: (path: string) => path === "/" },
  { href: "/sell", label: "Sell", match: (path: string) => path.startsWith("/sell") },
  { href: "/dashboard", label: "My account", match: (path: string) => path.startsWith("/dashboard") },
];

export function SiteHeader({
  user,
  unreadNotifications = 0,
  unreadMessages = 0,
}: {
  user: HeaderUser | null;
  unreadNotifications?: number;
  unreadMessages?: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");

  // Read the search word from the page address after the first paint. This
  // avoids useSearchParams in the header, which stops a static page build.
  useEffect(() => {
    setQuery(new URLSearchParams(window.location.search).get("q") ?? "");
  }, []);

  // The account menu keeps itself inside the viewport. Floating UI measures the
  // free space around the trigger, flips the menu above it when the space below
  // is too small, shifts it sideways to stay off the screen edges, and caps its
  // height so a long menu scrolls inside instead of running off the page.
  const { refs, floatingStyles, context } = useFloating({
    open: menuOpen,
    onOpenChange: setMenuOpen,
    placement: "bottom-end",
    strategy: "fixed",
    middleware: [
      offset(8),
      flip({ padding: 12 }),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply({ availableHeight, availableWidth, elements }) {
          Object.assign(elements.floating.style, {
            maxHeight: `${Math.max(0, Math.floor(availableHeight))}px`,
            maxWidth: `${Math.max(0, Math.floor(availableWidth))}px`,
          });
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    useDismiss(context),
  ]);

  const showSearch = pathname === "/";
  const isAdminUser = user?.role === "ADMIN";
  const navItems = isAdminUser
    ? [{ href: "/admin", label: "Admin", match: (path: string) => path.startsWith("/admin") }]
    : NAV;

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    const text = query.trim();
    router.push(text ? `/?q=${encodeURIComponent(text)}` : "/");
  }

  const accountState = user
    ? user.role === "ADMIN"
      ? "Administrator"
      : user.role === "BUYER"
        ? "Buy only · Student ID not needed to buy"
        : user.verified
          ? "Student ID verified"
          : "Student ID not verified"
    : "Sign in or create an account";

  return (
    <header className="header">
      <div className="headin">
        <Link className="brand" href="/" aria-label="Kampivo home">
          kampi<span>vo</span>
        </Link>

        <nav className="mainnav" aria-label="Main">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={item.match(pathname) ? "active" : ""}
              aria-current={item.match(pathname) ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {showSearch && (
          <form className="searchbar" onSubmit={submitSearch} role="search">
            <label className="sr-only" htmlFor="globalSearch">
              Search listings
            </label>
            <input
              id="globalSearch"
              name="q"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search books, electronics, services"
              autoComplete="off"
            />
            <button type="submit">
              <SearchIcon />
              <span>Search</span>
            </button>
          </form>
        )}

        <div className="headactions">
          {user && !isAdminUser && (
            <>
              <Link className="icon-btn" href="/messages" aria-label="Messages">
                <MessageIcon />
                {unreadMessages > 0 && <span className="icon-dot" aria-hidden="true" />}
              </Link>
              <Link className="icon-btn" href="/notifications" aria-label="Notifications">
                <BellIcon />
                {unreadNotifications > 0 && <span className="icon-dot" aria-hidden="true" />}
              </Link>
            </>
          )}

          <div className="profile-nav">
            <button
              type="button"
              className="profile-trigger"
              aria-haspopup="menu"
              aria-controls="account-menu"
              ref={refs.setReference}
              {...getReferenceProps()}
              aria-expanded={menuOpen}
            >
              <span className="profile-name">
                {user ? user.fullName.trim().split(/\s+/)[0] : "Sign in"}
              </span>
              <ChevronDownIcon className="profile-chevron" />
            </button>

            {menuOpen && (
              <div
                className="profile-menu"
                id="account-menu"
                ref={refs.setFloating}
                style={floatingStyles}
                {...getFloatingProps({
                  // Escape closes the menu and puts focus back on the button, so
                  // keyboard users are not dropped at the top of the page.
                  onKeyDown(event: React.KeyboardEvent) {
                    if (event.key === "Escape") {
                      (refs.domReference.current as HTMLElement | null)?.focus();
                    }
                  },
                })}
              >
                <div className="profile-menu-head">
                  <b>{user ? user.fullName : "Welcome to Kampivo"}</b>
                  <small>{accountState}</small>
                </div>

                {!isAdminUser && (
                  <Link href="/">
                    <GridIcon />
                    Browse marketplace
                  </Link>
                )}
                {user?.adminRole && (
                  <Link href="/admin">
                    <SettingsIcon />
                    Admin panel
                  </Link>
                )}
                {user && !isAdminUser && (
                  <Link href="/dashboard">
                    <UserIcon />
                    My account
                  </Link>
                )}
                {user && !isAdminUser && (
                  <Link href="/messages">
                    <MessageIcon />
                    Messages
                    {unreadMessages > 0 && <span className="menu-count">{unreadMessages}</span>}
                  </Link>
                )}
                {user && !isAdminUser && (
                  <Link href="/saved">
                    <HeartIcon />
                    Saved items
                  </Link>
                )}
                {user && !isAdminUser && (
                  <Link href="/account/settings">
                    <SettingsIcon />
                    Settings
                  </Link>
                )}
                {user && !isAdminUser && !user.verified && (
                  <Link href="/dashboard#verification">
                    <ShieldIcon />
                    Verify Student ID
                  </Link>
                )}
                {!isAdminUser && (
                  <Link className="sell-link" href="/sell">
                    <PlusIcon />
                    Post a listing
                  </Link>
                )}

                {user ? (
                  <form action={logoutAction}>
                    <button className="profile-signout" type="submit">
                      <LogOutIcon />
                      Sign out
                    </button>
                  </form>
                ) : (
                  <Link href="/account" style={{ paddingTop: 11, paddingBottom: 11 }}>
                    <UserIcon />
                    Sign in or create account
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/contracts/http";
import { unsubscribeDevice } from "./pushDevice";

const LINKS = [["/", "Home"], ["/lost", "Report lost"], ["/sighting", "Saw an animal"]] as const;

/** Fixed bottom navigation. Account, settings and log out sit under the menu button. */
export function NavBar() {
  const path = usePathname() ?? "";
  // Remembering where it was opened closes the menu when the page changes.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const [login, setLogin] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  const open = openAt === path;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch(api.currentOwner.path, { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(value => setLogin(api.currentOwner.response.parse(value)?.login ?? null))
      .catch(() => { if (!controller.signal.aborted) setLogin(null); });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenAt(null);
      button.current?.focus();
    };
    const onOutside = (event: Event) => {
      if (event.target instanceof Node && !nav.current?.contains(event.target)) setOpenAt(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    return () => {
      controller.abort();
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
    };
  }, [open]);

  async function logOut() {
    setError("");
    // A shared device must not keep showing this owner's alerts after log out.
    await unsubscribeDevice().catch(() => {});
    const response = await fetch(api.signOut.path, { method: api.signOut.method }).catch(() => null);
    if (!response?.ok) {
      setError("Could not log out. Try again.");
      return;
    }
    // A full load, so every screen forgets the signed-in owner.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/pet";
  }

  const close = () => setOpenAt(null);
  const inMenu = path.startsWith("/pet") || path === "/settings" || path === "/near";

  return (
    <nav ref={nav} className="pt-nav" aria-label="Main">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} className="pt-nav-item" aria-current={path === href ? "page" : undefined} onClick={close}>
          {label}
        </Link>
      ))}
      <button ref={button} type="button" className="pt-nav-item" aria-expanded={open} aria-controls="pt-nav-menu"
        data-current={inMenu || undefined} onClick={() => { setError(""); setOpenAt(open ? null : path); }}>
        <span className="pt-nav-bars" aria-hidden="true" />
        Menu
      </button>
      <div id="pt-nav-menu" className="pt-nav-menu" hidden={!open}>
        <Link href="/near" onClick={close}>Lost near me</Link>
        {login === undefined && <p role="status">Loading…</p>}
        {login === null && <Link href="/pet" onClick={close}>Log in or sign up</Link>}
        {login && <>
          <p>Signed in as <strong>{login}</strong></p>
          <Link href="/pet" onClick={close}>My account and pets</Link>
          <Link href="/settings" onClick={close}>Settings</Link>
          <button type="button" onClick={() => void logOut()}>Log out</button>
        </>}
        {error && <p role="alert">{error}</p>}
      </div>
    </nav>
  );
}

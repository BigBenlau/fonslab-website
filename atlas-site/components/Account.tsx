"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CheckCircle2, Download, LockKeyhole, X } from "lucide-react";
import { archiveBaseUrl } from "@/lib/archive";
import { labels, networkNames, type Labels, type Locale } from "@/lib/i18n";
import type { Release } from "@/lib/catalog";

type Network = keyof typeof networkNames;
const networks = Object.keys(networkNames) as Network[];
type Grant = {
  status: "pending" | "active" | "expired" | "revoked";
  expiresAt: string | null;
};
type User = { email: string; accountId: string; access: Record<Network, Grant> };
type Pass = { token: string; expiresAt: string };
type Access = {
  user: User | null;
  canDownload: (network: Network) => boolean;
  open: () => void;
  download: (release: Release, manifest: boolean) => Promise<void>;
};
const Account = createContext<Access | null>(null);
export function useAccess() {
  const access = useContext(Account);
  if (!access) throw new Error("Missing AccountProvider");
  return access;
}

const paymentUrl = process.env.NEXT_PUBLIC_PAYMENT_URL?.trim();
const apiErrors = {
  credentials: "memberCredentials", registration: "memberConflict", signin: "memberSession",
  invalid: "memberInvalid", limited: "memberLimited", missing: "memberChanged", changed: "memberChanged",
} as const;

async function request<T>(action: string, data?: Record<string, string>): Promise<T> {
  if (!window.isSecureContext) throw new Error("unavailable");
  const response = await fetch("/access/" + action, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
    ...(data && {
      method: "POST", headers: { "Content-Type": "application/json", "X-Atlas-Request": "1" },
      body: JSON.stringify(data),
    }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "unavailable");
  if (!result || (action === "cli" || action === "ticket" ? !result.token : !("user" in result))) {
    throw new Error("unavailable");
  }
  return result;
}

function message(e: unknown): keyof Labels {
  const code = e instanceof Error ? e.message : "";
  return Object.hasOwn(apiErrors, code) ? apiErrors[code as keyof typeof apiErrors] : "memberOffline";
}

function GrantStatus({ user, t, network }: { user: User; t: Labels; network?: string }) {
  const text = { active: t.memberActive, expired: t.memberExpired, revoked: t.memberRevoked, pending: t.memberPending };
  return <ul className="member-grants" aria-live="polite">
    {networks.filter(n => !network || n === network).map(n => {
      const item = user.access[n];
      return <li key={n} data-network={n}>
        <span>{networkNames[n]}</span>
        <strong className={item.status === "active" ? "member-active" : "member-wait"}>{text[item.status]}</strong>
        {item.expiresAt ? <small>{t.memberUntil} {stamp(item.expiresAt)}</small> :
          item.status === "active" && <small>{t.memberUnlimited}</small>}
      </li>;
    })}
  </ul>;
}

function stamp(utc: string) {
  return utc.slice(0, 19).replace("T", " ") + " UTC";
}

export function AccountProvider({ children, locale }: { children: ReactNode; locale: Locale }) {
  const t = labels(locale);
  const modal = useRef<HTMLDialogElement>(null);
  const [user, setUser] = useState<User | null>(null);
  const [join, setJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState<boolean>();
  const [error, setError] = useState<keyof Labels | null>(null);
  const [cli, setCli] = useState<Pass | null>(null);
  // Focus, dialog open and login can trigger overlapping requests. Ignore older
  // session replies so they cannot overwrite a more recent account change.
  const sequence = useRef(0);
  // This check controls the UI. The archive independently verifies the network
  // when issuing a ticket and again when the browser redeems it.
  const canDownload = (network: Network) => user?.access[network].status === "active";
  const anyPaid = networks.some(canDownload);
  const allPaid = networks.every(canDownload);

  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const result = await request<{ user: User | null }>("session");
      if (id !== sequence.current) return;
      setOffline(false);
      setUser(result.user);
      if (!networks.some(n => result.user?.access[n].status === "active")) setCli(null);
    } catch (e) {
      if (id !== sequence.current) return;
      setOffline(message(e) !== "memberSession");
      setUser(null);
      setCli(null);
    }
  }, []);
  useEffect(() => {
    const check = () => { if (!modal.current?.open) void refresh(); };
    const timer = window.setTimeout(check, 0);
    window.addEventListener("focus", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
    };
  }, [refresh]);

  useEffect(() => {
    if (!user) return;
    const now = Date.now();
    const ends = Object.values(user.access)
      .filter(grant => grant.status === "active" && grant.expiresAt)
      .map(grant => Date.parse(grant.expiresAt!)).filter(end => end > now);
    if (!ends.length) return;
    // Refresh at the earliest expiry. Long grants can exceed the maximum signed
    // 32-bit browser timer delay, so wake up and reschedule when necessary.
    const timer = window.setTimeout(() => void refresh(), Math.min(Math.min(...ends) - now + 500, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [refresh, user]);

  function open() {
    setJoin(false);
    setCli(null);
    setError(null);
    modal.current?.showModal();
    void refresh();
  }

  async function act(action: "register" | "login" | "logout" | "cli", data: Record<string, string> = {}) {
    setBusy(true);
    setError(null);
    setCli(null);
    sequence.current++;
    try {
      if (action === "cli") {
        const pass = await request<Pass>(action, {});
        if (modal.current?.open) setCli(pass);
      } else {
        const result = await request<{ user: User | null }>(action, data);
        setUser(result.user);
        setJoin(false);
        if (action === "logout") modal.current?.close();
      }
    } catch (e) {
      await refresh();
      if (!(e instanceof Error && e.message === "denied" && action === "cli")) setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  function identify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void act(join ? "register" : "login", { email: String(form.get("email")), password: String(form.get("password")) });
  }

  async function download(r: Release, manifest: boolean) {
    if (!canDownload(r.network)) return open();
    const resource = r.path + "/" + (manifest ? "manifest.json" : r.fileName ?? "data.ndjson.gz");
    try {
      // Only send the archive-relative path and the selected ZIP hash. The short-lived
      // ticket goes in the form body so copied URLs and browser history stay credential-free.
      const ticket = await request<Pass>("ticket", { resource, sha256: r.sha256 });
      // A normal form lets the browser stream the attachment directly from the archive host.
      const form = document.createElement("form");
      form.method = "post";
      form.action = archiveBaseUrl + resource;
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "ticket";
      input.value = ticket.token;
      form.append(input);
      document.body.append(form);
      form.submit();
      form.remove();
    } catch (e) {
      open();
      if (!(e instanceof Error && e.message === "denied")) setError(message(e));
    }
  }

  return <Account.Provider value={{ user, canDownload, open, download }}>
    {children}
    <dialog ref={modal} className="member-dialog" aria-labelledby="member-title"
      onClose={() => { setCli(null); modal.current?.querySelector("form")?.reset(); }}>
      <button className="member-close" aria-label={t.memberClose} onClick={() => modal.current?.close()}><X size={20}/></button>
      <p className="eyebrow" lang="en">Atlas Finance AI</p>
      <h2 id="member-title">{user ? t.member : join ? t.join : t.signIn}</h2>
      {offline === undefined ? <p>{t.loading}</p> : offline ? <><p role="alert">{t.memberOffline}</p>
        <button className="button secondary" onClick={() => void refresh()}>{t.retry}</button></> :
        !user ? <>
          <p>{join ? t.memberJoinIntro : t.memberIntro}</p>
          <form onSubmit={identify} key={join ? "join" : "login"} method="post">
            <label>{t.memberEmail}<input name="email" type="email" autoComplete="username" maxLength={254} required/></label>
            <label>{t.memberPassword}<input type="password" name="password" autoComplete={join ? "new-password" : "current-password"}
              minLength={15} maxLength={128} aria-describedby="member-rule" required/></label>
            <p id="member-rule" className="member-small">{t.passwordRule}</p>
            <button className="button primary" disabled={busy}>{busy ? t.memberBusy : join ? t.join : t.signIn}</button>
          </form>
          <button className="text-link member-swap" disabled={busy} onClick={() => { setJoin(!join); setError(null); }}>
            {join ? t.existingAccount : t.newAccount}
          </button>
        </> : <>
          <dl>
            <div><dt>{t.memberEmail}</dt><dd>{user.email}</dd></div>
            <div><dt>{t.memberId}</dt><dd><code>{user.accountId}</code></dd></div>
          </dl>
          <GrantStatus user={user} t={t}/>
          {!allPaid && <p>{networks.some(n => user.access[n].status === "pending") ? t.memberPendingText : t.memberInactiveText}</p>}
          {!allPaid && paymentUrl?.startsWith("https://") &&
            <a className="button primary" href={paymentUrl} target="_blank" rel="noopener noreferrer">{t.memberPayment}</a>}
          {anyPaid && <>
            <p>{t.memberActiveText}</p>
            <button className="button secondary" disabled={busy} onClick={() => void act("cli")}>{t.memberToken}</button>
            {cli && <label className="member-token">{t.tokenExpiry} {stamp(cli.expiresAt)}
              <input readOnly value={cli.token} autoComplete="off" onFocus={e => e.currentTarget.select()} />
              <span>{t.tokenHelp}</span>
            </label>}
          </>}
          <div className="member-actions">
            <button className="text-link" disabled={busy} onClick={() => { setError(null); void refresh(); }}>{t.memberRefresh}</button>
            <button className="text-link" disabled={busy} onClick={() => void act("logout")}>{t.signOut}</button>
          </div>
        </>}
      {!offline && error && <p className="warning" role="alert">{t[error]}</p>}
    </dialog>
  </Account.Provider>;
}

export function AccessNotice({ t, network }: { t: Labels; network?: string }) {
  const { open, canDownload, user } = useAccess();
  const paid = networks.some(n => (!network || n === network) && canDownload(n));
  return <div className="access-notice">
    {paid ? <CheckCircle2 size={20}/> : <LockKeyhole size={19}/>}
    <div>
      {user ? <GrantStatus user={user} t={t} network={network}/> : <strong>{t.memberGuest}</strong>}
      <p>{paid ? t.memberCommandHint : user ? t.memberCheck : t.memberIntro}</p>
    </div>
    <button type="button" className="button secondary" onClick={open}>{user ? t.member : t.signIn}</button>
  </div>;
}

export function DownloadButton({ r, manifest = false, t }: { r: Release; manifest?: boolean; t: Labels }) {
  const { canDownload, user, download } = useAccess();
  const paid = canDownload(r.network);
  const [busy, setBusy] = useState(false);
  const format = r.format === "zip" ? "ZIP" : r.format === "rmp" ? "RMP" : "NDJSON.gz";
  return <button type="button" disabled={busy} className={manifest ? "text-link" : "button primary"}
    onClick={async () => {
      setBusy(true);
      try { await download(r, manifest); } finally { setBusy(false); }
    }}>
    {paid ? <Download size={15}/> : <LockKeyhole size={15}/>}
    {manifest ? t.manifest : paid ? t.download + " " + format : user ? t.memberDownload : t.signIn}
  </button>;
}

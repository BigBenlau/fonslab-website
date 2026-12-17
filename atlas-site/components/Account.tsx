"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { SupportLinks } from "./SupportLinks";
import { CheckCircle2, Download, LockKeyhole, X } from "lucide-react";
import { archiveBaseUrl } from "@/lib/archive";
import { labels, networkNames, type Labels, type Locale } from "@/lib/i18n";
import type { Release } from "@/lib/catalog";

type Network = keyof typeof networkNames;
const networks = Object.keys(networkNames) as Network[];
type Grant = {
  status: "inactive" | "pending" | "active" | "expired" | "revoked";
  expiresAt: string | null;
};
type User = { verified: boolean; available: Network[]; email: string; accountId: string; access: Record<Network, Grant> };
type Pass = { token: string; expiresAt: string };
type Access = {
  user: User | null;
  offline?: boolean;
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
  denied: "memberCheck", unlisted: "memberUnavailable", code: "codeError",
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
  const text = { inactive: t.noAccess, active: t.memberActive, expired: t.memberExpired, revoked: t.memberRevoked, pending: t.memberPending };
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
  const [recover, setRecover] = useState(false);
  const [notice, setNotice] = useState<keyof Labels | null>(null);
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
  const available = user?.available ?? [];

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

  function changeMode(next: "login" | "register" | "recover") {
    setRecover(next === "recover");
    setJoin(next === "register");
    setError(null);
    setNotice(null);
  }

  function open() {
    changeMode("login");
    setJoin(false);
    setCli(null);
    setError(null);
    modal.current?.showModal();
    void refresh();
  }

  async function act(action: "apply" | "verify" | "reset" | "request-code" | "register" | "login" | "logout" | "cli", data: Record<string, string> = {}) {
    setBusy(true);
    setNotice(null);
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
        if (action === "request-code") setNotice("codeRequested");
        if (action === "apply") setNotice("applicationSent");
        if (action === "reset") { setRecover(false); setNotice("passwordChanged"); }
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
    if (recover) {
      void act("reset", { email: String(form.get("email")), password: String(form.get("password")), code: String(form.get("code")) });
      return;
    }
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
      // Keep the research page open on an expired ticket or changed file.
      // No credentials enter the URL. The archive reports errors only to its
      // configured site. A successful attachment stays a native streamed download.
      const frame = document.createElement("iframe");
      frame.hidden = true;
      frame.name = "atlas-" + crypto.randomUUID();
      const target = new URL(archiveBaseUrl + resource, window.location.href);
      target.searchParams.set("frame", "1");
      form.action = target.href;
      form.target = frame.name;
      document.body.append(frame);
      const cleanup = () => {
        window.removeEventListener("message", handle);
        window.clearTimeout(timer);
        frame.remove();
      };
      const handle = (event: MessageEvent) => {
        if (event.source !== frame.contentWindow || event.origin !== target.origin
          || typeof event.data?.atlasError !== "string") return;
        cleanup();
        open();
        setError(message(new Error(event.data.atlasError)));
      };
      const timer = window.setTimeout(cleanup, 120_000);
      window.addEventListener("message", handle);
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

  return <Account.Provider value={{ user, offline, canDownload, open, download }}>
    {children}
    <dialog ref={modal} className="member-dialog" aria-labelledby="member-title"
      onClose={() => { setCli(null); modal.current?.querySelector("form")?.reset(); }}>
      <button className="member-close" aria-label={t.memberClose} onClick={() => modal.current?.close()}><X size={20}/></button>
      <p className="eyebrow" lang="en">Atlas Finance AI</p>
      <h2 id="member-title">{user ? t.member : recover ? t.resetPassword : join ? t.join : t.signIn}</h2>
      {notice && <p role="status" className="member-message">{t[notice]}</p>}
      {offline === undefined ? <p>{t.loading}</p> : offline ? <><p role="alert">{t.memberOffline}</p>
        <button className="button secondary" onClick={() => void refresh()}>{t.retry}</button></> :
        !user ? <>
          <p>{recover ? t.recoveryIntro : join ? t.memberJoinIntro : t.loginIntro}</p>
          <form onSubmit={identify} key={recover ? "recover" : join ? "join" : "login"} method="post">
            <label>{t.memberEmail}<input name="email" type="email" autoComplete="username" maxLength={254} required/></label>
            {recover && <>
              <button className="text-link" disabled={busy} type="button" onClick={event => {
                const email = event.currentTarget.form?.elements.namedItem("email") as HTMLInputElement;
                if (email.reportValidity()) void act("request-code", { email: email.value, purpose: "reset" });
              }}>{t.sendCode}</button>
              <label>{t.resetCode}<input name="code" required autoComplete="one-time-code" autoCapitalize="off" maxLength={64}/></label>
            </>}
            <label>{recover ? t.newPassword : t.memberPassword}<input type="password" name="password" autoComplete={join || recover ? "new-password" : "current-password"}
              minLength={15} maxLength={128} aria-describedby="member-rule" required/></label>
            <p id="member-rule" className="member-small">{t.passwordRule}</p>
            <button className="button primary" disabled={busy}>{busy ? t.memberBusy : recover ? t.resetPassword : join ? t.join : t.signIn}</button>
          </form>
          {join && <p className="member-small">{t.privacy}</p>}
          <div className="member-actions">
            <button className="text-link" disabled={busy} onClick={() => changeMode(join || recover ? "login" : "register")}>
              {join || recover ? t.existingAccount : t.newAccount}
            </button>
            {!join && !recover && <button className="text-link" disabled={busy} onClick={() => changeMode("recover")}>{t.forgot}</button>}
          </div>
        </> : <>
          <dl>
            <div><dt>{t.memberEmail}</dt><dd>{user.email}</dd></div>
            <div><dt>{t.memberId}</dt><dd><code>{user.accountId}</code></dd></div>
          </dl>
          <GrantStatus user={user} t={t}/>
          {!user.verified && <form className="verification" onSubmit={e => {
            e.preventDefault();
            const code = String(new FormData(e.currentTarget).get("code"));
            void act("verify", { email: user.email, code });
          }}>
            <p>{t.verifyIntro}</p>
            <label>{t.verificationCode}<input name="code" required autoComplete="one-time-code" autoCapitalize="off" maxLength={64}/></label>
            <button className="button primary" disabled={busy}>{t.verifyEmail}</button>
            <button type="button" className="text-link" disabled={busy} onClick={() => void act("request-code", {email: user.email, purpose: "verify"})}>{t.sendCode}</button>
          </form>}
          {!available.length && !anyPaid && <p>{t.memberUnavailable}</p>}
          {user.verified && available.some(n => !canDownload(n)) && <>
            <p>{t.requestIntro}</p>
            {available.map(n => user.access[n].status === "pending" || canDownload(n) ? null :
              <button key={n} className="button secondary request-access" disabled={busy} onClick={() => void act("apply", {network:n})}>
                {t.applyAccess} · {networkNames[n]}
              </button>)}
          </>}
          {available.some(n => user.access[n].status === "pending") && <p>{t.memberPendingText}</p>}
          {user.verified && available.some(n => user.access[n].status === "pending") && paymentUrl?.startsWith("https://") &&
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
      <SupportLinks t={t}/>
      {!offline && error && <div className="warning" role="alert"><p>{t[error]}</p>
        {error === "memberChanged" && <button className="text-link" onClick={() => window.location.reload()}>{t.retry}</button>}
      </div>}
    </dialog>
  </Account.Provider>;
}

export function AccessNotice({ t, network }: { t: Labels; network?: string }) {
  const { open, canDownload, user, offline } = useAccess();
  if (offline) return <div className="access-notice" role="status"><LockKeyhole size={19}/><p>{t.memberOffline}</p>
    <button className="text-link" onClick={open}>{t.retry}</button></div>;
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

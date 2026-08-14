import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  BookOpen, CheckCircle2, ChevronRight, CircleUserRound, FolderOpen, Gauge,
  HardDriveDownload, Home, LogOut, Map, Minus, Play, RefreshCw, RotateCcw,
  Settings, Users, X
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { relaunch } from "@tauri-apps/plugin-process";
import { openUrl } from "@tauri-apps/plugin-opener";
import { check, type Update } from "@tauri-apps/plugin-updater";
import ReactMarkdown from "react-markdown";
import { api, formatRequestError, type Auth } from "./api";
import { compareVersions, type LauncherSelfUpdate, type ServerStatus } from "@skhodka/shared";

const LOGO_SRC = "/assets/logo.png";
type View = "home" | "manual" | "settings";
type UpdateState = "idle" | "checking" | "updating" | "ready" | "failed" | "playing" | "crashed";
type SelfUpdateState = "checking" | "none" | "available" | "downloading" | "installing" | "failed" | "offline";

const emptyStatus: ServerStatus = {
  online: false, unavailable: true, playersOnline: 0, maxPlayers: 0, ping: null, version: null,
  host: "135.181.126.175", port: 25885, address: "135.181.126.175:25885"
};

function resolveReleaseChannel(launcherVersion: string): "stable" | "dev" {
  return launcherVersion.includes("-") ? "dev" : "stable";
}

function AuthScreen({ onAuth }: { onAuth: (auth: Auth, remember: boolean) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [nickname, setNickname] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (mode === "register" && password !== confirmPassword) {
      setError("Пароли не совпадают");
      return;
    }
    setBusy(true);
    try {
      const auth = mode === "login"
        ? await api.login(nickname, password)
        : await api.register(nickname, password, confirmPassword);
      await onAuth(auth, remember);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось выполнить запрос");
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: "login" | "register") {
    setMode(next);
    setError("");
    setConfirmPassword("");
  }

  return <main className="login-shell">
    <section className="login-card enter-card">
      <img className="login-logo" src={LOGO_SRC} alt="Сходка Даунов" />
      <p className="eyebrow">MINI MINNESOTA</p>
      <h1>{mode === "login" ? "ВХОД" : "РЕГИСТРАЦИЯ"}</h1>
      <p className="muted">{mode === "login" ? "Войдите в игровой аккаунт" : "Создайте новый игровой аккаунт"}</p>
      <div className="auth-tabs">
        <button type="button" className={mode === "login" ? "active" : ""} onClick={() => switchMode("login")}>ВХОД</button>
        <button type="button" className={mode === "register" ? "active" : ""} onClick={() => switchMode("register")}>РЕГИСТРАЦИЯ</button>
      </div>
      <form onSubmit={submit}>
        <label>НИКНЕЙМ<input value={nickname} onChange={(event) => setNickname(event.target.value)} autoComplete="username" minLength={3} maxLength={32} required /></label>
        <label>ПАРОЛЬ<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={8} required /></label>
        {mode === "register" && <label>ПОДТВЕРЖДЕНИЕ ПАРОЛЯ<input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={8} required /></label>}
        <label className="remember"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /> Запомнить меня</label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "ПОДОЖДИТЕ..." : mode === "login" ? "ВОЙТИ" : "СОЗДАТЬ АККАУНТ"} <ChevronRight size={19} /></button>
      </form>
    </section>
  </main>;
}

function PasswordChange({ accessToken }: { accessToken: string }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);
    if (newPassword !== confirmPassword) {
      setFeedback({ kind: "error", text: "Новый пароль и подтверждение не совпадают" });
      return;
    }
    setBusy(true);
    try {
      await api.changePassword(accessToken, currentPassword, newPassword);
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
      setFeedback({ kind: "success", text: "Пароль успешно изменён" });
    } catch (cause) {
      setFeedback({ kind: "error", text: cause instanceof Error ? cause.message : "Не удалось изменить пароль" });
    } finally {
      setBusy(false);
    }
  }

  return <section className="password-panel enter-card">
    <h2>СМЕНА ПАРОЛЯ</h2>
    <form onSubmit={submit}>
      <label>ТЕКУЩИЙ ПАРОЛЬ<input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" minLength={8} required /></label>
      <label>НОВЫЙ ПАРОЛЬ<input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" minLength={8} required /></label>
      <label>ПОДТВЕРЖДЕНИЕ<input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={8} required /></label>
      {feedback && <p className={feedback.kind === "error" ? "error" : "password-success"}>{feedback.text}</p>}
      <button className="primary" disabled={busy}>{busy ? "СОХРАНЕНИЕ..." : "ИЗМЕНИТЬ ПАРОЛЬ"}</button>
    </form>
  </section>;
}

function ManualPage() {
  const [manual, setManual] = useState<{ content: string; updatedAt: string } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true); setError("");
    try { setManual(await api.manual()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Мануал недоступен"); }
    finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  return <main className="manual-page">
    <header className="page-header enter-card">
      <div><p className="eyebrow">БАЗА ЗНАНИЙ</p><h1>МАНУАЛ</h1></div>
      <button className="icon-button" onClick={load} disabled={loading} title="Обновить мануал"><RefreshCw /></button>
    </header>
    <section className="manual-card enter-card">
      {loading && <div className="manual-state"><RefreshCw className="spin" /><b>Загружаем актуальный мануал...</b></div>}
      {!loading && error && <div className="manual-state error"><BookOpen /><b>{error}</b><button className="secondary" onClick={load}>ПОВТОРИТЬ</button></div>}
      {!loading && manual && <>
        <div className="manual-meta">ОБНОВЛЕНО {new Date(manual.updatedAt).toLocaleString("ru-RU")}</div>
        <article className="markdown">
          <ReactMarkdown
            skipHtml
            components={{
              a: ({ href, children }) => <a href={href} onClick={(event) => {
                event.preventDefault();
                if (href && /^https?:\/\//i.test(href)) void openUrl(href);
              }}>{children}</a>
            }}
          >{manual.content}</ReactMarkdown>
        </article>
      </>}
    </section>
  </main>;
}

export default function App() {
  const [auth, setAuth] = useState<Auth | null>(null);
  const [view, setView] = useState<View>("home");
  const [status, setStatus] = useState<ServerStatus>(emptyStatus);
  const [updateState, setUpdateState] = useState<UpdateState>("idle");
  const [progress, setProgress] = useState<number | null>(0);
  const [message, setMessage] = useState("Готово к запуску");
  const [ram, setRam] = useState(4096);
  const [fullscreen, setFullscreen] = useState(true);
  const [launcherVersion, setLauncherVersion] = useState("0.1.0");
  const [gameVersion, setGameVersion] = useState("—");
  const [dynmapUrl, setDynmapUrl] = useState<string | null>(null);
  const [selfUpdateState, setSelfUpdateState] = useState<SelfUpdateState>("checking");
  const [selfUpdateMeta, setSelfUpdateMeta] = useState<LauncherSelfUpdate | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<Update | null>(null);
  const [selfUpdateProgress, setSelfUpdateProgress] = useState<number | null>(null);
  const [selfUpdateError, setSelfUpdateError] = useState("");
  const [updateCheckNonce, setUpdateCheckNonce] = useState(0);
  const checkedUpdate = useRef(-1);
  const [rememberSession, setRememberSession] = useState(false);
  const restoredSession = useRef(false);

  useEffect(() => {
    if (restoredSession.current) return;
    restoredSession.current = true;
    invoke<string | null>("load_refresh_token").then(async (token) => {
      if (!token) return;
      try {
        const refreshed = await api.refresh(token);
        const account = await api.me(refreshed.accessToken);
        setAuth({ ...refreshed, account });
        setRememberSession(true);
        await invoke("save_refresh_token", { token: refreshed.refreshToken });
      } catch { await invoke("delete_refresh_token"); }
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (checkedUpdate.current === updateCheckNonce) return;
    checkedUpdate.current = updateCheckNonce;
    setSelfUpdateState("checking"); setSelfUpdateError("");
    void (async () => {
      try {
        const current = await getVersion();
        setLauncherVersion(current);
        const updateChannel = resolveReleaseChannel(current);
        const metadata = await api.selfUpdate(current, updateChannel);
        setSelfUpdateMeta(metadata);
        const update = await check({ timeout: 15_000, headers: { "x-update-channel": updateChannel } });
        if (update && compareVersions(update.version, current) > 0) {
          setPendingUpdate(update); setSelfUpdateState("available");
        } else {
          setPendingUpdate(null); setSelfUpdateState("none");
        }
      } catch (cause) {
        setSelfUpdateState("offline");
        setSelfUpdateError(cause instanceof Error ? cause.message : "Сервис обновлений недоступен");
      }
    })();
  }, [updateCheckNonce]);

  useEffect(() => {
    api.status().then(setStatus).catch(() => setStatus(emptyStatus));
    api.contentConfig().then((config) => setDynmapUrl(config.dynmapUrl)).catch(() => setDynmapUrl(null));
    const timer = setInterval(() => api.status().then(setStatus).catch(() => setStatus(emptyStatus)), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    invoke<boolean>("is_game_running").then((running) => {
      if (running) { setUpdateState("playing"); setMessage("Minecraft запущен"); setProgress(0); }
    }).catch(() => undefined);
    const unlisten = listen<{ exitCode?: number | null }>("game-exited", (event) => {
      if (event.payload.exitCode != null && event.payload.exitCode !== 0) {
        setUpdateState("crashed"); setMessage("Игра завершилась с ошибкой");
      } else {
        setUpdateState("idle"); setMessage("Готово к запуску");
      }
      setProgress(0);
    });
    return () => { void unlisten.then((dispose) => dispose()); };
  }, []);

  const stateLabel = useMemo(() => ({
    idle: "ИГРАТЬ", checking: "ПРОВЕРКА...", updating: "ОБНОВЛЕНИЕ...",
    ready: "ИГРАТЬ", failed: "ПОВТОРИТЬ", playing: "ИГРА ЗАПУЩЕНА", crashed: "ПОПРОБОВАТЬ СНОВА"
  }[updateState]), [updateState]);
  const mandatoryLauncherUpdate = Boolean(selfUpdateMeta && compareVersions(launcherVersion, selfUpdateMeta.minimumVersion) < 0);
  const showGameProgress = updateState === "checking" || updateState === "updating";

  async function installLauncherUpdate() {
    if (!pendingUpdate || selfUpdateState === "downloading" || selfUpdateState === "installing") return;
    setSelfUpdateState("downloading"); setSelfUpdateProgress(null); setSelfUpdateError("");
    let downloaded = 0;
    let total: number | undefined;
    try {
      await pendingUpdate.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength; setSelfUpdateProgress(total ? 0 : null);
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          setSelfUpdateProgress(total ? Math.min(100, Math.round(downloaded / total * 100)) : null);
        } else {
          setSelfUpdateState("installing"); setSelfUpdateProgress(100);
        }
      });
      await relaunch();
    } catch (cause) {
      setSelfUpdateState("failed");
      setSelfUpdateError(`${cause instanceof Error ? cause.message : "Ошибка проверки подписи или установки"}. Рабочая версия лаунчера сохранена.`);
    }
  }

  async function loggedIn(next: Auth, remember: boolean) {
    setAuth(next); setRememberSession(remember);
    if (remember) await invoke("save_refresh_token", { token: next.refreshToken });
    else await invoke("delete_refresh_token");
  }

  async function prepareAndPlay() {
    if (!auth || ["checking", "updating", "playing"].includes(updateState)) return;
    try {
      setUpdateState("checking"); setMessage("Проверяем файлы игры..."); setProgress(null);
      const refreshed = await api.refresh(auth.refreshToken);
      const activeAuth = { ...auth, ...refreshed };
      setAuth(activeAuth);
      if (rememberSession) await invoke("save_refresh_token", { token: refreshed.refreshToken });
      const launcherVer = await getVersion();
      setLauncherVersion(launcherVer);
      const { manifest, url } = await api.manifest(resolveReleaseChannel(launcherVer));
      setGameVersion(manifest.build);
      setUpdateState("updating"); setMessage("Проверяем Java 21, Minecraft 1.21.1 и Fabric...");
      await invoke("prepare_environment", { manifestUrl: url });
      setMessage(`Проверяем сборку ${manifest.build} (${manifest.files.length} файлов)...`);
      await invoke("update_instance", { manifestUrl: url });
      setMessage("Создаём игровую сессию...");
      const session = await api.gameSession(activeAuth.accessToken);
      const serverStatus = await api.status();
      setStatus(serverStatus); setProgress(100); setUpdateState("ready");
      setMessage(`Подключаемся к ${serverStatus.address}...`);
      await invoke("launch_game", {
        request: {
          ...session, ramMb: ram, fullscreen, graphicsProfile: "СТАНДАРТ",
          serverHost: serverStatus.host, serverPort: serverStatus.port
        }
      });
      setProgress(0); setUpdateState("playing"); setMessage("Minecraft запущен");
    } catch (cause) {
      setProgress(0); setUpdateState("failed"); setMessage(formatRequestError(cause));
    }
  }

  async function logout() {
    if (auth) await api.logout(auth.refreshToken).catch(() => undefined);
    await invoke("delete_refresh_token").catch(() => undefined);
    setAuth(null);
  }

  const updateDialog = (selfUpdateState === "available" || selfUpdateState === "failed" || mandatoryLauncherUpdate)
    ? <div className="modal-backdrop"><section className="update-dialog enter-card">
      <small>{mandatoryLauncherUpdate ? "ОБЯЗАТЕЛЬНОЕ ОБНОВЛЕНИЕ" : "ОБНОВЛЕНИЕ ЛАУНЧЕРА"}</small>
      <h2>Версия {pendingUpdate?.version ?? selfUpdateMeta?.latestVersion ?? "недоступна"}</h2>
      <p>{mandatoryLauncherUpdate
        ? `Текущая версия ${launcherVersion} ниже минимальной ${selfUpdateMeta?.minimumVersion}.`
        : (pendingUpdate?.body || "Доступна новая версия лаунчера.")}</p>
      {(selfUpdateState === "downloading" || selfUpdateState === "installing") && <div className="dialog-progress"><i style={{ width: `${selfUpdateProgress ?? 35}%` }} /></div>}
      {selfUpdateError && <p className="error">{selfUpdateError}</p>}
      <div><button className="primary" onClick={pendingUpdate ? installLauncherUpdate : () => setUpdateCheckNonce((value) => value + 1)}>{pendingUpdate ? "ОБНОВИТЬ" : "ПОВТОРИТЬ"}</button>
        {!mandatoryLauncherUpdate && <button className="secondary" onClick={() => setSelfUpdateState("none")}>ПОЗЖЕ</button>}</div>
    </section></div> : null;

  if (!auth) return <><AuthScreen onAuth={loggedIn} />{updateDialog}</>;

  return <div className="app-shell">
    <header className="titlebar" data-tauri-drag-region>
      <img className="titlebar-logo" src={LOGO_SRC} alt="Сходка Даунов" />
      <div className="titlebar-controls">
        <button onClick={() => getCurrentWindow().minimize()}><Minus /></button>
        <button onClick={() => getCurrentWindow().close()}><X /></button>
      </div>
    </header>
    <aside>
      <div className="logo"><img src={LOGO_SRC} alt="Сходка Даунов" /><span>MINI MINNESOTA</span></div>
      <nav>
        <button className={view === "home" ? "active" : ""} onClick={() => setView("home")}><Home /> ГЛАВНАЯ</button>
        <button className={view === "manual" ? "active" : ""} onClick={() => setView("manual")}><BookOpen /> МАНУАЛ</button>
        <button disabled={!dynmapUrl} onClick={() => dynmapUrl && openUrl(dynmapUrl)} title={dynmapUrl ? "Открыть динамическую карту" : "Dynmap будет доступна позже"}><Map /> DYNMAP</button>
        <button className={view === "settings" ? "active" : ""} onClick={() => setView("settings")}><Settings /> НАСТРОЙКИ</button>
      </nav>
      <div className="profile"><CircleUserRound /><div><small>ПРОФИЛЬ</small><b>{auth.account.nickname}</b></div><button onClick={logout} title="Выйти"><LogOut /></button></div>
      <div className="sidebar-versions">ЛАУНЧЕР {launcherVersion}<br />ИГРА {gameVersion}</div>
    </aside>

    {view === "home" && <main className="content">
      <section className="hero enter-card">
        <div className="hero-copy">
          <p className="eyebrow">ДОБРО ПОЖАЛОВАТЬ В</p>
          <img className="hero-logo" src={LOGO_SRC} alt="Сходка Даунов" />
          <p className="hero-subtitle">MINI MINNESOTA</p>
          <div className="hero-actions">
            <button className="play" onClick={prepareAndPlay} disabled={updateState === "playing" || mandatoryLauncherUpdate}><Play fill="currentColor" /> {mandatoryLauncherUpdate ? "ОБНОВИТЕ ЛАУНЧЕР" : stateLabel}</button>
            <button className="hero-settings" onClick={() => setView("settings")}><Settings /></button>
          </div>
        </div>
      </section>
      <section className="server-card enter-card">
        <div className="server-head"><div><small>ОСНОВНОЙ СЕРВЕР</small><h2>MINI MINNESOTA</h2><p className="server-address">{status.address}</p></div><span className={status.online ? "online" : "offline"}>{status.online ? "ONLINE" : status.unavailable ? "НЕДОСТУПЕН" : "OFFLINE"}</span></div>
        <div className="metrics">
          <div><Users /><span><small>ИГРОКИ</small><b>{status.playersOnline} / {status.maxPlayers || "—"}</b></span></div>
          <div><Gauge /><span><small>ПИНГ</small><b>{status.ping == null ? "—" : `${status.ping} MS`}</b></span></div>
          <div><CheckCircle2 /><span><small>СБОРКА</small><b>{status.version ?? "—"}</b></span></div>
        </div>
        <div className="players"><small>СЕЙЧАС В ИГРЕ</small><div>{status.players?.length ? status.players.map((name) => <span key={name}>{name}</span>) : <em>{status.online ? "Список игроков скрыт" : "Сервер недоступен"}</em>}</div></div>
      </section>
      <section className="side-cards enter-card">
        <article className="update-card"><HardDriveDownload /><div><small>СОСТОЯНИЕ ИГРЫ</small><b>{message}</b>
          {showGameProgress && <><div className={`bar ${progress == null ? "indeterminate" : ""}`}><i style={{ width: progress == null ? "35%" : `${progress}%` }} /></div><span>{progress == null ? "ВЫПОЛНЯЕТСЯ" : `${progress}%`}</span></>}
        </div></article>
      </section>
    </main>}

    {view === "manual" && <ManualPage />}

    {view === "settings" && <main className="settings-page">
      <header className="page-header enter-card"><div><p className="eyebrow">КОНФИГУРАЦИЯ</p><h1>НАСТРОЙКИ</h1></div></header>
      <section className="settings-grid enter-card">
        <label><span>ОПЕРАТИВНАЯ ПАМЯТЬ <b>{ram / 1024} ГБ</b></span><input type="range" min="2048" max="8192" step="1024" value={ram} onChange={(event) => setRam(Number(event.target.value))} /></label>
        <label className="toggle"><span>ПОЛНОЭКРАННЫЙ РЕЖИМ</span><input type="checkbox" checked={fullscreen} onChange={(event) => setFullscreen(event.target.checked)} /></label>
      </section>
      <PasswordChange accessToken={auth.accessToken} />
      <div className="actions enter-card">
        <button onClick={prepareAndPlay}><RotateCcw /> ВОССТАНОВИТЬ ИГРУ</button>
        <button onClick={() => invoke("open_instance_folder", { folder: "logs" })}><FolderOpen /> ОТКРЫТЬ ЛОГИ</button>
        <button onClick={logout}><LogOut /> ВЫЙТИ</button>
      </div>
    </main>}
    {updateDialog}
  </div>;
}

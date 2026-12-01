import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { ArrowUpRight, KeyRound, LockKeyhole, ShieldCheck } from "lucide-react";
import { ParticleField } from "./components/particle-field";
import { deriveVaultKey } from "./lib/crypto";
import { isSupabaseConfigured, missingSupabaseVariables, supabase } from "./lib/supabase";
import Workspace from "./Workspace";

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(isSupabaseConfigured);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!supabase) return;
    let active = true;

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      setSession(data.session);
      if (error) setMessage("Não foi possível recuperar a sessão. Inicie sessão novamente.");
      setCheckingSession(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (!nextSession) setVaultKey(null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function activateVault(secret: string) {
    const key = await deriveVaultKey(secret);
    setVaultKey(key);
    setPassword("");
    setMessage("");
  }

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setMessage("");
    const secret = password;
    setPassword("");

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: secret,
      });
      if (error || !data.session) throw new Error("Credenciais inválidas ou acesso não autorizado.");
      setSession(data.session);
      await activateVault(secret);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível iniciar sessão.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUnlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const secret = password;
    setPassword("");
    try {
      const currentSession = session;
      if (!supabase || !currentSession?.user.email) throw new Error("Sessão inválida.");
      const { data, error } = await supabase.auth.signInWithPassword({
        email: currentSession.user.email,
        password: secret,
      });
      if (error || !data.session || data.user.id !== currentSession.user.id) {
        throw new Error("Credenciais inválidas.");
      }
      setSession(data.session);
      await activateVault(secret);
    } catch {
      setMessage("Não foi possível desbloquear a biblioteca. Confirme a palavra-passe da conta e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    if (supabase) await supabase.auth.signOut();
    setVaultKey(null);
    setSession(null);
    setPassword("");
  }

  if (!isSupabaseConfigured) return <MissingConfig />;

  if (checkingSession) {
    return (
      <main className="session-check" aria-live="polite">
        <BrandMark />
        <span className="loading-orbit" aria-hidden="true" />
        <p>A verificar o acesso privado…</p>
      </main>
    );
  }

  if (!session) {
    return (
      <AuthPage
        mode="signin"
        email={email}
        password={password}
        busy={busy}
        message={message}
        onEmailChange={setEmail}
        onPasswordChange={setPassword}
        onSubmit={handleSignIn}
      />
    );
  }

  if (!vaultKey) {
    return (
      <AuthPage
        mode="unlock"
        email={session.user.email ?? "Conta autorizada"}
        password={password}
        busy={busy}
        message={message}
        onEmailChange={setEmail}
        onPasswordChange={setPassword}
        onSubmit={handleUnlock}
        onSignOut={handleSignOut}
      />
    );
  }

  return <Workspace session={session} vaultKey={vaultKey} onSignOut={handleSignOut} />;
}

function MissingConfig() {
  return (
    <main className="config-page">
      <div className="config-card">
        <BrandMark />
        <div className="eyebrow">CONFIGURAÇÃO NECESSÁRIA</div>
        <h1>O acesso privado ainda não está configurado.</h1>
        <p>
          Defina as variáveis públicas do Supabase em <code>app/frontend/.env.local</code> e volte a
          iniciar a aplicação.
        </p>
        <ul className="missing-list">
          {missingSupabaseVariables.map((name) => (
            <li key={name}>
              <span className="missing-dot" />
              <code>{name}</code>
            </li>
          ))}
        </ul>
        <div className="config-footnote">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>Use apenas a URL e a chave publicável do projeto. Nunca uma service role key.</span>
        </div>
      </div>
      <div className="config-aside" aria-hidden="true">
        <div className="orbit-art">
          <span className="orbit-orbit orbit-one" />
          <span className="orbit-orbit orbit-two" />
          <span className="orbit-orbit orbit-three" />
          <span className="orbit-core" />
        </div>
        <span>ATOMICA / CONTRATOS</span>
      </div>
    </main>
  );
}

interface AuthPageProps {
  mode: "signin" | "unlock";
  email: string;
  password: string;
  busy: boolean;
  message: string;
  onEmailChange: (email: string) => void;
  onPasswordChange: (password: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onSignOut?: () => void;
}

function AuthPage({
  mode,
  email,
  password,
  busy,
  message,
  onEmailChange,
  onPasswordChange,
  onSubmit,
  onSignOut,
}: AuthPageProps) {
  const isUnlock = mode === "unlock";
  return (
    <main className="auth-page">
      <section className="auth-visual" aria-label="Contratos Atomica">
        <div className="particle-scope auth-particle-scope"><ParticleField /></div>
        <div className="auth-visual-top">
          <BrandMark />
          <span className="private-pill">
            <span /> PRIVADO
          </span>
        </div>
        <div className="auth-editorial">
          <div className="eyebrow">REVISÃO · CONTROLO · CONFIANÇA</div>
          <h1>
            Cada alteração,
            <br />
            no seu <em>lugar.</em>
          </h1>
          <p>Um espaço reservado para acompanhar documentos, versões e decisões com clareza.</p>
          <div className="auth-visual-rule" />
          <div className="auth-points">
            <div>
              <span className="auth-point-icon cyan"><LockKeyhole size={15} /></span>
              <span>Conteúdo cifrado no navegador</span>
            </div>
            <div>
              <span className="auth-point-icon yellow"><ArrowUpRight size={15} /></span>
              <span>Histórico de revisão rastreável</span>
            </div>
          </div>
        </div>
        <div className="auth-visual-bottom">
          <div className="auth-coordinate">38°43′ N&nbsp;&nbsp; 9°08′ W</div>
          <span>© ATOMICA · ESPAÇO DE TRABALHO</span>
        </div>
        <div className="auth-watermark" aria-hidden="true">
          <span className="orbit-orbit orbit-one" />
          <span className="orbit-orbit orbit-two" />
          <span className="orbit-orbit orbit-three" />
          <span className="orbit-core" />
        </div>
      </section>

      <section className="auth-form-side">
        <div className="auth-form-mobile-brand"><BrandMark /></div>
        <div className="auth-form-card">
          <div className="auth-form-icon">
            {isUnlock ? <KeyRound size={20} /> : <LockKeyhole size={20} />}
          </div>
          <div className="eyebrow">{isUnlock ? "BIBLIOTECA CIFRADA" : "ÁREA RESERVADA"}</div>
          <h2>{isUnlock ? "Desbloquear biblioteca" : "Iniciar sessão"}</h2>
          <p className="auth-form-intro">
            {isUnlock
              ? "A sessão está ativa. Introduza a palavra-passe da conta para derivar a chave que abre os documentos neste dispositivo."
              : "Entre com a conta individual autorizada para consultar a biblioteca de documentos."}
          </p>
          <form onSubmit={onSubmit} className="login-form">
            {!isUnlock && (
              <label className="field-label">
                Email
                <input
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => onEmailChange(event.target.value)}
                  placeholder="nome@empresa.pt"
                  required
                />
              </label>
            )}
            {isUnlock && (
              <div className="signed-in-as">
                <span>SESSÃO ATIVA</span>
                <strong>{email}</strong>
              </div>
            )}
            <label className="field-label">
              Palavra-passe
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => onPasswordChange(event.target.value)}
                placeholder="••••••••••••"
                required
                minLength={32}
              />
              <span className="field-helper">
                {isUnlock ? "32 caracteres ou mais; usada apenas em memória para abrir o conteúdo cifrado." : "Use 32 caracteres ou mais. A palavra-passe não é guardada pela aplicação."}
              </span>
            </label>
            {message && <div className="form-alert" role="alert">{message}</div>}
            <button type="submit" className="primary-button auth-submit" disabled={busy}>
              {busy ? <span className="button-spinner" /> : null}
              {busy ? "A validar…" : isUnlock ? "Desbloquear documentos" : "Entrar na área privada"}
              {!busy && <ArrowUpRight size={16} />}
            </button>
          </form>
          {isUnlock && onSignOut && (
            <button type="button" className="text-button signout-link" onClick={onSignOut}>
              Terminar sessão nesta conta
            </button>
          )}
          <div className="auth-encryption-note">
            <ShieldCheck size={15} />
            <span>Palavra-passe e chave de cifragem permanecem apenas na memória desta sessão.</span>
          </div>
        </div>
        <div className="auth-footer">ACESSO INDIVIDUAL · SEM REGISTO PÚBLICO</div>
      </section>
    </main>
  );
}

function BrandMark() {
  return (
    <div className="brand-mark">
      <span className="brand-symbol" aria-hidden="true">
        <span className="brand-orbit brand-orbit-a" />
        <span className="brand-orbit brand-orbit-b" />
        <span className="brand-orbit brand-orbit-c" />
        <span className="brand-nucleus" />
      </span>
      <span className="brand-word">ATOMICA<span> / CONTRATOS</span></span>
    </div>
  );
}

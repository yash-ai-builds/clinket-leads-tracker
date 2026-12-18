import { useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ArrowRight, LogOut } from 'lucide-react';
import logo from '../assets/brand/clinket-logo.svg';
import { supabase, type Member } from '../lib/supabase';
import { useStore } from '../lib/store';
import { stopSync } from '../lib/sync';

/** Cloud mode only: sign in with email + password (accounts are created by an admin in SQL), then check the team list. */
export default function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [member, setMember] = useState<Member | null | undefined>(undefined);
  const [checkError, setCheckError] = useState<string | null>(null);

  useEffect(() => {
    supabase!.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase!.auth.onAuthStateChange((ev, s) => {
      if (ev === 'SIGNED_OUT') {
        stopSync();
        useStore.setState({ member: null, pipeline: {}, selected: null });
      }
      // a token refresh keeps the same person: don't re-check the team list for it
      setSession((cur) => (ev === 'TOKEN_REFRESHED' && cur && s && cur.user.id === s.user.id ? cur : s));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return setMember(session === null ? null : undefined);
    let cancelled = false;
    (async () => {
      // RLS only lets team members read this table, so an outsider gets an empty list.
      const { data, error } = await supabase!.from('team_members').select('email,name,role').order('name');
      if (cancelled) return;
      setCheckError(error ? `${error.message}${error.hint ? ` (${error.hint})` : ''}` : null);
      const all = (data ?? []) as Member[];
      const me = all.find((m) => m.email.toLowerCase() === session.user.email?.toLowerCase()) ?? null;
      setMember(me);
      if (me) useStore.setState({ member: me, me: me.name, team: all.map((m) => m.name) });
    })();
    return () => {
      cancelled = true;
    };
  }, [session]);

  if (session === undefined || (session && member === undefined)) return <Shell><p className="muted">Checking your sign-in…</p></Shell>;
  if (!session) return <SignIn />;
  if (!member)
    return (
      <Shell>
        <h2>You're signed in, but not on the team list</h2>
        <p className="muted">
          <b>{session.user.email}</b> doesn't have access yet. Ask an admin to give this email access.
        </p>
        {checkError && <div className="note">Couldn't read the team list: {checkError}</div>}
        <button className="btn" onClick={() => supabase!.auth.signOut()}>
          <LogOut size={15} /> Use another email
        </button>
      </Shell>
    );
  return <>{children}</>;
}

function SignIn() {
  const [email, setEmail] = useState(localStorage.getItem('lcc:lastEmail') ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const signIn = async () => {
    setBusy(true);
    setErr(null);
    localStorage.setItem('lcc:lastEmail', email.trim());
    const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setErr(/invalid login/i.test(error.message) ? 'Wrong email or password.' : error.message);
  };

  return (
    <Shell>
      <h2>Sign in</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void signIn();
        }}
      >
        <label className="field">
          <span>Email</span>
          <input className="inp" type="email" required autoFocus={!email} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input className="inp" type="password" required autoFocus={!!email} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button className="btn primary lg" disabled={busy || !email || !password}>
          {busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={16} />
        </button>
      </form>
      {err && <div className="note">{err}</div>}
      <p className="tiny">No account yet? Ask your admin. Access is set up by them.</p>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-card">
        <img src={logo} alt="Clinket" />
        <span className="brand-tag">Lead Control Center</span>
        {children}
      </div>
    </div>
  );
}

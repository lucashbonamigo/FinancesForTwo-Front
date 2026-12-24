import React, { useState } from 'react';
import { Heart, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { errorMessage } from '../lib/api';

type Mode = 'login' | 'register' | 'invite';

function readInviteToken(): string {
  return new URLSearchParams(window.location.search).get('invite') ?? '';
}

function clearInviteFromUrl(): void {
  window.history.replaceState({}, '', window.location.pathname);
}

function parseMoney(value: string): number {
  const parsed = parseFloat(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-brand-800 focus:ring-2 focus:ring-brand-100';
const labelClass = 'block text-xs font-bold text-slate-700 mb-1';

export const AuthScreen: React.FC = () => {
  const { login, register, acceptInvite, sessionMessage } = useAuth();
  const inviteToken = readInviteToken();

  const [mode, setMode] = useState<Mode>(inviteToken ? 'invite' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [partner1Name, setPartner1Name] = useState('Lucas');
  const [partner2Name, setPartner2Name] = useState('Stefani');
  const [partner1Balance, setPartner1Balance] = useState('');
  const [partner2Balance, setPartner2Balance] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    if (next !== 'invite') clearInviteFromUrl();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else if (mode === 'register') {
        await register({
          name: name.trim(),
          email: email.trim(),
          password,
          partner1Name: partner1Name.trim() || 'Lucas',
          partner2Name: partner2Name.trim() || 'Stefani',
          partner1OpeningBalance: parseMoney(partner1Balance),
          partner2OpeningBalance: parseMoney(partner2Balance),
        });
        clearInviteFromUrl();
      } else {
        await acceptInvite({ token: inviteToken, name: name.trim(), email: email.trim(), password });
        clearInviteFromUrl();
      }
    } catch (submitError) {
      setError(errorMessage(submitError));
      setSubmitting(false);
    }
  };

  const title =
    mode === 'login' ? 'Entrar' : mode === 'register' ? 'Criar conta do casal' : 'Aceitar convite';
  const subtitle =
    mode === 'login'
      ? 'Acesse o painel financeiro de vocês.'
      : mode === 'register'
        ? 'Você será o responsável pelo casal e poderá convidar seu par.'
        : 'Crie seu acesso para entrar no painel compartilhado.';

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8FAF9] px-4 py-10">
      <div className="w-full max-w-md">
        <div className="flex items-center justify-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-tr from-brand-800 to-emerald-500 flex items-center justify-center text-white shadow-sm">
            <Heart className="w-5 h-5 fill-white/80" />
          </div>
          <span className="font-extrabold text-slate-900 text-xl tracking-tight">Finanças a Dois</span>
        </div>

        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 sm:p-8">
          <h1 className="text-xl font-black text-slate-900">{title}</h1>
          <p className="text-xs text-slate-500 mt-1 mb-6">{subtitle}</p>

          {sessionMessage && mode === 'login' && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-800">
              {sessionMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {mode !== 'login' && (
              <div>
                <label className={labelClass} htmlFor="auth-name">
                  Seu nome
                </label>
                <input
                  id="auth-name"
                  className={inputClass}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="name"
                  required
                />
              </div>
            )}

            <div>
              <label className={labelClass} htmlFor="auth-email">
                E-mail
              </label>
              <input
                id="auth-email"
                type="email"
                className={inputClass}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </div>

            <div>
              <label className={labelClass} htmlFor="auth-password">
                Senha
              </label>
              <input
                id="auth-password"
                type="password"
                className={inputClass}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
              />
              {mode !== 'login' && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Mínimo de 10 caracteres, com letra maiúscula, minúscula e número.
                </p>
              )}
            </div>

            {mode === 'register' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass} htmlFor="auth-p1">
                      Parceiro(a) 1
                    </label>
                    <input
                      id="auth-p1"
                      className={inputClass}
                      value={partner1Name}
                      onChange={(event) => setPartner1Name(event.target.value)}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="auth-p2">
                      Parceiro(a) 2
                    </label>
                    <input
                      id="auth-p2"
                      className={inputClass}
                      value={partner2Name}
                      onChange={(event) => setPartner2Name(event.target.value)}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass} htmlFor="auth-b1">
                      Saldo inicial 1 (R$)
                    </label>
                    <input
                      id="auth-b1"
                      className={inputClass}
                      inputMode="decimal"
                      placeholder="0,00"
                      value={partner1Balance}
                      onChange={(event) => setPartner1Balance(event.target.value)}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="auth-b2">
                      Saldo inicial 2 (R$)
                    </label>
                    <input
                      id="auth-b2"
                      className={inputClass}
                      inputMode="decimal"
                      placeholder="0,00"
                      value={partner2Balance}
                      onChange={(event) => setPartner2Balance(event.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-brand-800 hover:bg-brand-900 disabled:opacity-60 text-white font-bold text-sm py-3 transition cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'login' ? 'Entrar' : mode === 'register' ? 'Criar conta' : 'Entrar no casal'}
            </button>
          </form>

          <div className="mt-5 text-center text-xs text-slate-500">
            {mode === 'login' ? (
              <>
                Ainda não tem conta?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-bold text-brand-800 hover:underline cursor-pointer"
                >
                  Criar conta do casal
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-bold text-brand-800 hover:underline cursor-pointer"
              >
                Já tenho conta, quero entrar
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

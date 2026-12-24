import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, LogOut, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authApi, errorMessage } from '../lib/api';

export const AccountMenu: React.FC = () => {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  if (!user) return null;

  const createInvite = async () => {
    setCreating(true);
    setInviteError(null);
    setCopied(false);
    try {
      const invitation = await authApi.createInvitation();
      setInviteLink(`${window.location.origin}/?invite=${invitation.token}`);
    } catch (error) {
      setInviteLink(null);
      setInviteError(errorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  const copyLink = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={user.email}
        className="flex items-center justify-center w-9 h-9 rounded-full bg-slate-800 text-white text-xs font-bold hover:bg-slate-700 transition cursor-pointer"
      >
        {user.name.trim().charAt(0).toUpperCase() || '?'}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 rounded-2xl border border-slate-200 bg-white shadow-xl p-3 z-50"
        >
          <div className="px-2 pb-2 border-b border-slate-100">
            <p className="text-sm font-bold text-slate-900 truncate">{user.name}</p>
            <p className="text-xs text-slate-500 truncate">{user.email}</p>
          </div>

          {user.role === 'OWNER' && (
            <div className="py-2 border-b border-slate-100">
              <button
                type="button"
                onClick={createInvite}
                disabled={creating}
                className="w-full flex items-center gap-2 px-2 py-2 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                {creating ? 'Gerando convite...' : 'Convidar parceiro(a)'}
              </button>

              {inviteLink && (
                <div className="mt-2 px-2">
                  <p className="text-[11px] text-slate-500 mb-1">
                    Envie este link (válido por tempo limitado e de uso único):
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input
                      readOnly
                      value={inviteLink}
                      onFocus={(event) => event.currentTarget.select()}
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-700"
                    />
                    <button
                      type="button"
                      onClick={copyLink}
                      title="Copiar link"
                      className="shrink-0 p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {inviteError && <p className="mt-2 px-2 text-[11px] font-semibold text-rose-700">{inviteError}</p>}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              void logout();
            }}
            className="mt-2 w-full flex items-center gap-2 px-2 py-2 rounded-lg text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sair
          </button>
        </div>
      )}
    </div>
  );
};

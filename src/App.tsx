import React from 'react';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AuthScreen } from './components/AuthScreen';
import { FinanceApp } from './FinanceApp';

function Gate() {
  const { status, user } = useAuth();

  if (status === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAF9]">
        <div className="flex items-center gap-3 text-slate-500 text-sm font-semibold">
          <Loader2 className="w-5 h-5 animate-spin" />
          Carregando...
        </div>
      </div>
    );
  }

  if (status === 'anonymous') {
    return <AuthScreen />;
  }

  // A chave reinicia todo o estado da aplicação ao trocar de usuário.
  return <FinanceApp key={user?.id} />;
}

export function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}

export default App;

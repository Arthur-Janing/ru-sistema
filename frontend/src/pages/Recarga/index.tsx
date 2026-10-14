import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CircleCheck,
  CreditCard,
  ExternalLink,
  IdCard,
  Info,
  LockKeyhole,
  QrCode,
  WalletCards,
  WifiOff,
  X,
} from 'lucide-react';
import type { Tab } from '../../App';

// Login da Autenticação Centralizada da UFSC já apontando para o app.ufsc.br,
// onde fica "PIX e Saldo". Não dá pra embutir num iframe: sistemas.ufsc.br
// responde X-Frame-Options: DENY (ver decisoes-tecnicas.md, "Recarga do cartão").
export const RECARGA_URL = 'https://sistemas.ufsc.br/login?service=https://app.ufsc.br/auth';

const OPENED_KEY = 'ru:recarga-aberta-em';
// Voltar ao app depois disso já não conta como "voltando da recarga".
const RETURN_WINDOW_MS = 60 * 60 * 1000;

function readOpenedAt(): number | null {
  try {
    const value = Number(sessionStorage.getItem(OPENED_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeOpenedAt(value: number | null) {
  try {
    if (value === null) sessionStorage.removeItem(OPENED_KEY);
    else sessionStorage.setItem(OPENED_KEY, String(value));
  } catch {
    // sem storage (aba privada etc.) só não mostra o "de volta"
  }
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

interface RecargaPageProps {
  onNavigate: (tab: Tab) => void;
}

// Recarga do cartão do RU. O pagamento é do sistema oficial da UFSC
// (app.ufsc.br), então esta tela só prepara e faz a passagem: abre o site
// numa aba nova — no PWA instalado isso vira o navegador por cima do app
// (Custom Tab no Android, visualizador do Safari no iOS), que fecha de volta
// aqui. Ao voltar, a página reconhece e confirma que o crédito entra sozinho.
export function RecargaPage({ onNavigate }: RecargaPageProps) {
  const online = useOnline();
  const [returned, setReturned] = useState(false);

  useEffect(() => {
    function checkReturn() {
      if (document.visibilityState !== 'visible') return;
      const openedAt = readOpenedAt();
      if (openedAt !== null && Date.now() - openedAt < RETURN_WINDOW_MS) setReturned(true);
    }
    checkReturn();
    document.addEventListener('visibilitychange', checkReturn);
    return () => document.removeEventListener('visibilitychange', checkReturn);
  }, []);

  function dismissReturn() {
    writeOpenedAt(null);
    setReturned(false);
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="page-head__text">
          <span className="eyebrow eyebrow--blue">Cartão do RU · Campus Araranguá</span>
          <h1>Recarga de créditos</h1>
          <p className="lead">
            A recarga é feita no app.ufsc.br, o sistema oficial da UFSC. Ele abre por cima do RU
            Sistema — quando terminar, é só fechar para voltar para cá.
          </p>
        </div>
      </header>

      {returned && (
        <div className="notice notice--success recharge-back" role="status">
          <CircleCheck size={18} aria-hidden="true" />
          <div className="recharge-back__text">
            <strong>De volta ao RU Sistema.</strong>
            <span>
              Se você pagou por PIX ou cartão de crédito, o crédito entra no cartão automaticamente
              — não precisa fazer mais nada aqui.
            </span>
            <div className="recharge-back__actions">
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  dismissReturn();
                  onNavigate('cardapio');
                }}
              >
                Ver o cardápio
              </button>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-icon btn-ghost recharge-back__close"
            aria-label="Fechar aviso"
            onClick={dismissReturn}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <section
        className="panel panel--surface panel--accent recharge-card"
        aria-labelledby="recarga-titulo"
      >
        <div className="recharge-route" aria-hidden="true">
          <span className="recharge-route__node">
            <span className="brand-mark">RU</span>
            RU Sistema
          </span>
          <span className="recharge-route__line">
            <ArrowRight size={16} />
          </span>
          <span className="recharge-route__node recharge-route__node--ufsc">
            <span className="recharge-route__seal">UFSC</span>
            app.ufsc.br
          </span>
        </div>

        <h2 id="recarga-titulo">Recarregar o cartão</h2>
        <p className="muted">
          Você entra com o seu login da UFSC (idUFSC, matrícula, e-mail, CPF ou gov.br), confere o
          saldo e escolhe quanto quer colocar.
        </p>

        <a
          className={`btn btn-primary btn-lg btn-block${online ? '' : ' btn--disabled'}`}
          href={RECARGA_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={online ? undefined : true}
          onClick={(event) => {
            if (!online) {
              event.preventDefault();
              return;
            }
            writeOpenedAt(Date.now());
          }}
        >
          <CreditCard size={18} aria-hidden="true" />
          Abrir recarga no app.ufsc.br
          <ExternalLink size={15} aria-hidden="true" />
          <span className="visually-hidden">(abre o site da UFSC)</span>
        </a>

        {online ? (
          <p className="recharge-card__privacy">
            <LockKeyhole size={14} aria-hidden="true" />
            <span>
              O login acontece no site da UFSC (sistemas.ufsc.br). O RU Sistema não vê nem guarda
              sua senha nem seus dados de pagamento.
            </span>
          </p>
        ) : (
          <p className="notice notice--info" role="status">
            <WifiOff size={16} aria-hidden="true" />
            <span>
              Sem conexão agora. A recarga precisa de internet — tente de novo quando voltar.
            </span>
          </p>
        )}
      </section>

      <section className="panel" aria-labelledby="recarga-passos">
        <h2 id="recarga-passos" className="recharge-steps__title">
          Como funciona
        </h2>
        <ol className="recharge-steps">
          <li>
            <span className="recharge-steps__icon" aria-hidden="true">
              <IdCard size={18} strokeWidth={1.75} />
            </span>
            <div>
              <strong>Entre com o login da UFSC</strong>
              <span>Na Autenticação Centralizada — a mesma senha dos outros sistemas da UFSC.</span>
            </div>
          </li>
          <li>
            <span className="recharge-steps__icon" aria-hidden="true">
              <WalletCards size={18} strokeWidth={1.75} />
            </span>
            <div>
              <strong>Abra “PIX e Saldo”</strong>
              <span>Confira o saldo do cartão e escolha o valor da recarga.</span>
            </div>
          </li>
          <li>
            <span className="recharge-steps__icon" aria-hidden="true">
              <QrCode size={18} strokeWidth={1.75} />
            </span>
            <div>
              <strong>Pague por PIX ou cartão de crédito</strong>
              <span>
                A compensação é automática: o crédito entra no cartão sem precisar de comprovante.
              </span>
            </div>
          </li>
        </ol>
      </section>

      <p className="menu-notice">
        <Info size={15} aria-hidden="true" />
        <span>
          Desde 18/03/2025 a entrada no RU de Araranguá é só com o cartão. Perdeu o seu? A 2ª via é
          pedida pela UFSC e fica pronta em até 3 dias úteis (
          <a href="https://ara.ufsc.br/ru/" target="_blank" rel="noopener noreferrer">
            ara.ufsc.br/ru
          </a>
          ).
        </span>
      </p>
    </div>
  );
}

import { useState, type ReactNode } from 'react';
import {
  Copy,
  Ellipsis,
  EllipsisVertical,
  Menu,
  MonitorDown,
  Share,
  Smartphone,
  SquarePlus,
  X,
} from 'lucide-react';
import { Dialog } from './Dialog';
import type { InstallMode } from '../hooks/useInstallPrompt';
import type { InstallGuide } from '../lib/install';

interface InstallBannerProps {
  mode: InstallMode;
  guide: InstallGuide | null;
  onInstall: () => void;
  onDismiss: () => void;
}

// PWA — banner "instale o app" (ver useInstallPrompt). Onde o navegador
// oferece, o botão abre o diálogo nativo de instalação; nos demais abre o
// passo a passo daquele navegador (lib/install.ts).
export function InstallBanner({ mode, guide, onInstall, onDismiss }: InstallBannerProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const help = guide ? GUIDES[guide] : null;

  return (
    <div role="region" aria-label="Instalar o aplicativo" className="banner banner--install">
      <div className="banner__text">
        {guide ? (
          <Smartphone size={18} aria-hidden="true" />
        ) : (
          <MonitorDown size={18} aria-hidden="true" />
        )}
        <span>
          {guide === 'in-app'
            ? 'Abra no navegador para instalar o RU Sistema'
            : guide
              ? 'Instale o RU Sistema na tela inicial do celular'
              : // sem guia = computador (Chrome/Edge oferecem instalar como app)
                'Instale o RU Sistema como aplicativo neste computador'}
        </span>
      </div>

      <div className="banner__actions">
        <button
          type="button"
          onClick={mode === 'prompt' || !help ? onInstall : () => setHelpOpen(true)}
          className="btn btn-sm btn-primary"
        >
          {mode === 'prompt' ? 'Instalar' : 'Como instalar'}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dispensar convite de instalação"
          className="btn btn-sm btn-icon btn-ghost"
        >
          <X size={18} />
        </button>
      </div>

      {help && (
        <Dialog
          open={helpOpen}
          title={help.title}
          onClose={() => setHelpOpen(false)}
          actions={
            <>
              {guide === 'in-app' && <CopyLinkButton />}
              <button type="button" className="btn btn-primary" onClick={() => setHelpOpen(false)}>
                Entendi
              </button>
            </>
          }
        >
          <ol className="install-steps">
            {help.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          {help.note && <p className="small muted">{help.note}</p>}
          <p className="small muted">
            Os nomes das opções podem variar um pouco conforme a versão do navegador.
          </p>
        </Dialog>
      )}
    </div>
  );
}

// No navegador embutido de outro app nem sempre existe "Abrir no navegador";
// copiar o endereço e colar no Safari/Chrome sempre funciona.
function CopyLinkButton() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn"
      onClick={() => {
        navigator.clipboard
          ?.writeText(window.location.origin)
          .then(() => setCopied(true))
          .catch(() => setCopied(false));
      }}
    >
      <Copy size={16} aria-hidden="true" /> {copied ? 'Endereço copiado' : 'Copiar endereço'}
    </button>
  );
}

const icon = (Icon: typeof Share) => <Icon size={16} aria-hidden="true" />;

const ADD_HOME = (
  <>
    Toque em {icon(SquarePlus)} <strong>Adicionar à Tela de Início</strong> (role a lista se não
    aparecer) e confirme em <strong>Adicionar</strong>.
  </>
);

const IOS_NOTE =
  'Abrindo pelo ícone, o app fica em tela cheia e você pode ativar os avisos do RU no sino.';

const ANDROID_CONFIRM = (
  <>
    Confirme em <strong>Instalar</strong> (ou <strong>Adicionar</strong>). O ícone do RU aparece na
    tela inicial.
  </>
);

interface Guide {
  title: string;
  steps: ReactNode[];
  note?: string;
}

const GUIDES: Record<InstallGuide, Guide> = {
  'ios-safari': {
    title: 'Adicionar à Tela de Início',
    steps: [
      <>
        Toque em {icon(Share)} <strong>Compartilhar</strong> na barra do Safari. Se não aparecer,
        toque antes em {icon(Ellipsis)}.
      </>,
      ADD_HOME,
    ],
    note: IOS_NOTE,
  },
  'ios-chrome': {
    title: 'Adicionar à Tela de Início',
    steps: [
      <>
        Toque em {icon(Share)} <strong>Compartilhar</strong>, na barra de endereço (no topo, à
        direita).
      </>,
      ADD_HOME,
    ],
    note: IOS_NOTE,
  },
  'ios-firefox': {
    title: 'Adicionar à Tela de Início',
    steps: [
      <>
        Toque no menu {icon(Menu)} (barra de baixo, à direita) e depois em{' '}
        <strong>Compartilhar</strong>.
      </>,
      ADD_HOME,
    ],
    note: IOS_NOTE,
  },
  'ios-edge': {
    title: 'Adicionar à Tela de Início',
    steps: [
      <>
        Toque em {icon(Ellipsis)} (barra de baixo) e depois em {icon(Share)}{' '}
        <strong>Compartilhar</strong>.
      </>,
      ADD_HOME,
    ],
    note: IOS_NOTE,
  },
  'ios-other': {
    title: 'Adicionar à Tela de Início',
    steps: [
      <>
        Toque em {icon(Share)} <strong>Compartilhar</strong> (às vezes fica dentro do menu do
        navegador).
      </>,
      ADD_HOME,
    ],
    note: 'Se a opção não aparecer neste navegador, abra o endereço no Safari e faça por lá.',
  },
  'android-chrome': {
    title: 'Instalar o app',
    steps: [
      <>Toque em {icon(EllipsisVertical)} (no topo, à direita).</>,
      <>
        Toque em <strong>Adicionar à tela inicial</strong> (ou <strong>Instalar app</strong>).
      </>,
      ANDROID_CONFIRM,
    ],
  },
  'android-samsung': {
    title: 'Instalar o app',
    steps: [
      <>Toque no menu {icon(Menu)} (barra de baixo, à direita).</>,
      <>
        Toque em <strong>Adicionar página a</strong> e escolha <strong>Tela inicial</strong>.
      </>,
      ANDROID_CONFIRM,
    ],
    note: 'Se aparecer um ícone de instalar na barra de endereço, pode tocar nele direto.',
  },
  'android-firefox': {
    title: 'Instalar o app',
    steps: [
      <>Toque em {icon(EllipsisVertical)} (ao lado da barra de endereço).</>,
      <>
        Toque em <strong>Adicionar à tela inicial</strong> (ou <strong>Instalar</strong>).
      </>,
      ANDROID_CONFIRM,
    ],
  },
  'android-edge': {
    title: 'Instalar o app',
    steps: [
      <>Toque em {icon(Ellipsis)} (barra de baixo, no meio).</>,
      <>
        Toque em <strong>Adicionar ao telefone</strong> ou <strong>Adicionar à tela inicial</strong>{' '}
        (deslize o menu se não aparecer).
      </>,
      ANDROID_CONFIRM,
    ],
  },
  'android-opera': {
    title: 'Instalar o app',
    steps: [
      <>Toque em {icon(EllipsisVertical)} (no topo, à direita).</>,
      <>
        Toque em <strong>Adicionar a…</strong> e escolha <strong>Tela inicial</strong>.
      </>,
      ANDROID_CONFIRM,
    ],
  },
  'android-other': {
    title: 'Instalar o app',
    steps: [
      <>
        Abra o menu do navegador ({icon(EllipsisVertical)} ou {icon(Menu)}).
      </>,
      <>
        Procure <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.
      </>,
      ANDROID_CONFIRM,
    ],
    note: 'Se a opção não existir neste navegador, abra o endereço no Chrome e faça por lá.',
  },
  'in-app': {
    title: 'Abra no navegador',
    steps: [
      <>
        Este link abriu dentro de outro app (Instagram, Facebook...), que não instala aplicativos.
      </>,
      <>
        Toque em {icon(Ellipsis)} ou {icon(EllipsisVertical)} e escolha{' '}
        <strong>Abrir no navegador</strong> (ou <strong>Abrir no Safari/Chrome</strong>). Se não
        houver essa opção, copie o endereço e cole no navegador.
      </>,
      <>Lá, toque de novo em "Como instalar" e siga os passos.</>,
    ],
  },
};

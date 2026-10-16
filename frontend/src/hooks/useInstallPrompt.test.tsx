// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInstallPrompt } from './useInstallPrompt';
import { InstallBanner } from '../components/InstallBanner';
import { detectInstallGuide } from '../lib/install';

// PWA — convite de instalação: botão nativo onde o navegador oferece
// (beforeinstallprompt) e passo a passo por navegador onde não oferece.

const UA = {
  iosSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iosChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1',
  iosFirefox:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/141.0 Mobile/15E148 Safari/605.1.15',
  iosEdge:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/138.3351.83 Mobile/15E148 Safari/605.1.15',
  iosInstagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 389.0.0.20.98 (iPhone15,2; iOS 18_5; pt_BR)',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36',
  androidSamsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:141.0) Gecko/141.0 Firefox/141.0',
  androidEdge:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36 EdgA/138.0.3351.83',
  androidOpera:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36 OPR/90.0.4800.80',
  androidWebView:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36',
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
};

describe('detectInstallGuide', () => {
  it.each([
    [UA.iosSafari, 0, 'ios-safari'],
    [UA.iosChrome, 0, 'ios-chrome'],
    [UA.iosFirefox, 0, 'ios-firefox'],
    [UA.iosEdge, 0, 'ios-edge'],
    [UA.iosInstagram, 0, 'in-app'],
    [UA.ipad, 5, 'ios-safari'],
    [UA.androidChrome, 0, 'android-chrome'],
    [UA.androidSamsung, 0, 'android-samsung'],
    [UA.androidFirefox, 0, 'android-firefox'],
    [UA.androidEdge, 0, 'android-edge'],
    [UA.androidOpera, 0, 'android-opera'],
    [UA.androidWebView, 0, 'in-app'],
    [UA.desktopChrome, 0, null],
    [UA.ipad, 0, null], // Mac de verdade (sem toque)
  ])('%s → %s', (ua, touch, expected) => {
    expect(detectInstallGuide(ua, touch)).toBe(expected);
  });
});

function setUserAgent(ua: string) {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(ua);
}

function fireBeforeInstallPrompt(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn().mockResolvedValue(undefined),
    userChoice: Promise.resolve({ outcome }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

describe('useInstallPrompt', () => {
  beforeEach(async () => {
    localStorage.clear();
    setUserAgent(UA.desktopChrome);
    // zera o estado do módulo (evento guardado / "instalado") entre os testes:
    // um convite recusado deixa { prompt: null, installed: false }
    const { result, unmount } = renderHook(() => useInstallPrompt());
    fireBeforeInstallPrompt('dismissed');
    await act(() => result.current.install());
    unmount();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('no computador sem evento do navegador, não mostra nada', () => {
    const { result } = renderHook(() => useInstallPrompt());
    expect(result.current.mode).toBeNull();
  });

  it('beforeinstallprompt habilita o botão e install() abre o diálogo nativo uma vez', async () => {
    const { result } = renderHook(() => useInstallPrompt());
    const event = fireBeforeInstallPrompt();

    expect(event.defaultPrevented).toBe(true);
    expect(result.current.mode).toBe('prompt');

    await act(() => result.current.install());

    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(result.current.mode).toBeNull();
  });

  it.each([UA.iosChrome, UA.androidFirefox, UA.iosInstagram])(
    'celular sem botão nativo (%s) mostra o passo a passo',
    (ua) => {
      setUserAgent(ua);
      const { result } = renderHook(() => useInstallPrompt());
      expect(result.current.mode).toBe('manual');
      expect(result.current.guide).toBe(detectInstallGuide(ua));
    }
  );

  it('dispensar esconde e é lembrado no próximo carregamento', () => {
    setUserAgent(UA.iosSafari);
    const { result, unmount } = renderHook(() => useInstallPrompt());

    act(() => result.current.dismiss());
    expect(result.current.mode).toBeNull();

    unmount();
    expect(renderHook(() => useInstallPrompt()).result.current.mode).toBeNull();
  });
});

describe('InstallBanner', () => {
  afterEach(cleanup);

  it('modo prompt: "Instalar" chama onInstall', async () => {
    const onInstall = vi.fn();
    render(
      <InstallBanner
        mode="prompt"
        guide="android-chrome"
        onInstall={onInstall}
        onDismiss={vi.fn()}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Instalar' }));
    expect(onInstall).toHaveBeenCalled();
  });

  it('no computador (sem guia) não fala em "celular"', () => {
    render(<InstallBanner mode="prompt" guide={null} onInstall={vi.fn()} onDismiss={vi.fn()} />);

    expect(screen.getByText('Instale o RU Sistema como aplicativo neste computador')).toBeTruthy();
    expect(screen.queryByText(/celular/)).toBeNull();
  });

  it('modo manual: "Como instalar" abre o passo a passo do navegador', async () => {
    render(
      <InstallBanner mode="manual" guide="ios-firefox" onInstall={vi.fn()} onDismiss={vi.fn()} />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Como instalar' }));
    const dialog = screen.getByRole('dialog', { name: 'Adicionar à Tela de Início' });
    expect(dialog.textContent).toContain('barra de baixo');
  });

  it('navegador embutido: orienta a abrir no navegador e oferece copiar o endereço', async () => {
    render(<InstallBanner mode="manual" guide="in-app" onInstall={vi.fn()} onDismiss={vi.fn()} />);

    expect(screen.getByText('Abra no navegador para instalar o RU Sistema')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Como instalar' }));
    expect(screen.getByRole('dialog', { name: 'Abra no navegador' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copiar endereço/ })).toBeTruthy();
  });
});

import { Info, MapPin } from 'lucide-react';

// Rodapé institucional. Dados verificados (não inventados) em ara.ufsc.br —
// ver decisoes-tecnicas.md#camada-institucional-ufsc: o RU do Campus
// Araranguá é disponibilizado pela PRAE, o acompanhamento é da CIAE do campus
// e o endereço é o da unidade Jardim das Avenidas. O aviso final existe porque
// a identidade visual ficou próxima da oficial — importa deixar claro que isto
// é um protótipo acadêmico, não um canal da universidade. Siglas por extenso
// ficam no <abbr title> pra manter o rodapé curto no celular. No desktop o
// horário sai daqui porque o rodapé do menu lateral já mostra.
export function Footer() {
  return (
    <footer className="appfooter">
      <div className="appfooter__inner">
        <div className="appfooter__brand">
          <span className="appfooter__title">RU · UFSC Campus Araranguá</span>
          <p>
            Serviço da <abbr title="Pró-Reitoria de Permanência e Assuntos Estudantis">PRAE</abbr>,
            acompanhado pela{' '}
            <abbr title="Coordenadoria de Serviços Integrados de Apoio ao Estudante">CIAE</abbr>.
            <span className="appfooter__hours">
              {' '}
              Aberto todos os dias, inclusive fins de semana e feriados.
            </span>
          </p>
        </div>
        <address>
          <MapPin size={13} aria-hidden="true" />
          <span>
            Rod. Gov. Jorge Lacerda, 3201 — Jardim das Avenidas, Araranguá/SC · CEP 88906-072
          </span>
        </address>
        <p className="appfooter__disclaimer">
          <Info size={13} aria-hidden="true" />
          <span>
            Protótipo acadêmico (DEC0013 – Projeto Integrador I, Eng. de Computação UFSC) — não é um
            canal oficial da universidade.
          </span>
        </p>
      </div>
    </footer>
  );
}

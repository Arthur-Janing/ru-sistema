import { CalendarDays, Info, MapPin } from 'lucide-react';

// Rodapé institucional. Dados verificados (não inventados) em ara.ufsc.br —
// ver decisoes-tecnicas.md#camada-institucional-ufsc: o RU do Campus
// Araranguá é disponibilizado pela PRAE, o acompanhamento é da CIAE do campus
// e o endereço é o da unidade Jardim das Avenidas. O aviso final existe porque
// a identidade visual ficou próxima da oficial — importa deixar claro que isto
// é um protótipo acadêmico, não um canal da universidade.
export function Footer() {
  return (
    <footer className="appfooter">
      <div className="appfooter__grid">
        <div className="appfooter__brand">
          <span className="appfooter__title">
            Restaurante Universitário · UFSC Campus Araranguá
          </span>
          <p className="small muted">
            Serviço da Pró-Reitoria de Permanência e Assuntos Estudantis (PRAE), acompanhado pela
            Coordenadoria de Serviços Integrados de Apoio ao Estudante (CIAE).
          </p>
        </div>
        <address>
          <span>
            <MapPin size={15} aria-hidden="true" />
            Unidade Jardim das Avenidas — Rod. Gov. Jorge Lacerda, 3201, Jardim das Avenidas,
            Araranguá/SC, CEP 88906-072
          </span>
          <span>
            <CalendarDays size={15} aria-hidden="true" />
            Aberto todos os dias, inclusive fins de semana e feriados.
          </span>
        </address>
      </div>
      <p className="appfooter__disclaimer">
        <Info size={14} aria-hidden="true" />
        <span>
          Protótipo acadêmico desenvolvido na disciplina DEC0013 – Projeto Integrador I (Engenharia
          de Computação, UFSC Araranguá) — não é um canal oficial de comunicação da universidade.
        </span>
      </p>
    </footer>
  );
}

// Rodapé institucional. Dados verificados (não inventados) — ver
// decisoes-tecnicas.md#camada-institucional-ufsc: o RU é vinculado à PRAE e o
// endereço é o do campus principal da UFSC. O aviso final existe porque a
// identidade visual ficou próxima da oficial — importa deixar claro que isto
// é um protótipo acadêmico, não um canal da universidade.
export function Footer() {
  return (
    <footer className="appfooter">
      <span className="appfooter__title">
        Restaurante Universitário · Universidade Federal de Santa Catarina
      </span>
      <address>
        Vinculado à Pró-Reitoria de Permanência e Assuntos Estudantis (PRAE) · Campus Universitário
        Reitor João David Ferreira Lima, Trindade — Florianópolis/SC
      </address>
      <p className="appfooter__disclaimer">
        Protótipo acadêmico desenvolvido para a disciplina de Engenharia de Software (UFSC) — não é
        um canal oficial de comunicação da universidade.
      </p>
    </footer>
  );
}

import { useEffect, useState } from 'react';
import { Printer, QrCode as QrCodeIcon } from 'lucide-react';
import { QrCode } from '../../components/QrCode';
import { evaluationLink, type MealLink } from '../../lib/evaluation';
import { MEAL_LABELS, MEALS } from '../../lib/meals';

const OPTIONS: { value: MealLink; label: string; hint: string }[] = [
  {
    value: 'agora',
    label: 'Qualquer refeição',
    hint: 'Para as mesas: abre na refeição do horário em que o QR é lido.',
  },
  ...MEALS.map((meal) => ({
    value: meal as MealLink,
    label: MEAL_LABELS[meal],
    hint: `Para a fila ou o balcão do ${MEAL_LABELS[meal].toLowerCase()}: abre sempre nessa refeição.`,
  })),
];

// RF05/RF14 — cartaz para imprimir e colar nas mesas e na fila: o QR abre o
// Avaliar já na refeição certa (App.tsx, ?refeicao=), e o estudante avalia
// sentado, enquanto ainda lembra da comida. Sem identificação: é o mesmo
// formulário anônimo do app.
export function AdminQrPoster() {
  const [meal, setMeal] = useState<MealLink>('agora');
  const link = evaluationLink(window.location.origin, meal);
  const mealLabel = meal === 'agora' ? null : MEAL_LABELS[meal];

  // imprime só o cartaz (index.css, body.printing-poster) e volta ao normal
  useEffect(() => {
    const done = () => document.body.classList.remove('printing-poster');
    window.addEventListener('afterprint', done);
    return () => {
      window.removeEventListener('afterprint', done);
      done();
    };
  }, []);

  function print() {
    document.body.classList.add('printing-poster');
    window.print();
  }

  return (
    <section className="panel stack" aria-labelledby="qr-titulo">
      <div className="panel-head">
        <h2 id="qr-titulo">
          <QrCodeIcon size={18} aria-hidden="true" /> Cartaz com QR code
        </h2>
        <span className="muted small">para as mesas e a fila do RU</span>
      </div>
      <p className="muted">
        Quem lê o QR cai direto na avaliação, com a refeição já marcada. Imprima em A4 (ou A5) e
        cole onde as pessoas comem — é o jeito mais simples de ter mais respostas.
      </p>

      <div className="field">
        <label htmlFor="qr-refeicao">Refeição do cartaz</label>
        <select
          id="qr-refeicao"
          className="input"
          value={meal}
          onChange={(e) => setMeal(e.target.value as MealLink)}
        >
          {OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <span className="field__hint">{OPTIONS.find((o) => o.value === meal)?.hint}</span>
      </div>

      <div className="qr-poster" aria-label="Prévia do cartaz">
        <div className="qr-poster__brand">
          <span className="brand-mark" aria-hidden="true">
            RU
          </span>
          <span>Restaurante Universitário · UFSC Araranguá</span>
        </div>
        <h3 className="qr-poster__title">
          {mealLabel ? `Como estava o ${mealLabel.toLowerCase()}?` : 'Como estava a refeição?'}
        </h3>
        <p className="qr-poster__lead">Aponte a câmera e avalie em 1 minuto. É anônimo.</p>
        <QrCode className="qr-poster__code" value={link} label={`QR code para ${link}`} />
        <p className="qr-poster__url">{link.replace(/^https?:\/\//, '')}</p>
        <p className="qr-poster__foot">
          Sua resposta ajuda a CIAE e a nutricionista a melhorar o cardápio. Protótipo acadêmico,
          não é um canal oficial da UFSC.
        </p>
      </div>

      <div className="row row--wrap">
        <button type="button" className="btn btn-primary" onClick={print}>
          <Printer size={16} /> Imprimir cartaz
        </button>
        <a className="btn btn-secondary" href={link} target="_blank" rel="noreferrer">
          Testar o link
        </a>
      </div>
    </section>
  );
}

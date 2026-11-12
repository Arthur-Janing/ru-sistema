import { useState } from 'react';
import { useDishes } from '../../hooks/useDishes';
import { AdminDishes } from './AdminDishes';
import { AdminMenuPlanner } from './AdminMenuPlanner';
import { AdminMenuSettings } from './AdminMenuSettings';

type Section = 'cardapio' | 'pratos' | 'config';

const SECTIONS: { value: Section; label: string }[] = [
  { value: 'cardapio', label: 'Cardápio da semana' },
  { value: 'pratos', label: 'Pratos' },
  { value: 'config', label: 'Configurações' },
];

// RF01 Cadastro de Cardápio / RF02 Atualização de Cardápio.
// A aba tem três partes: "Cardápio da semana" (AdminMenuPlanner — cadastra,
// atualiza e remove, de uma refeição à semana inteira, na mesma tela),
// "Pratos" (AdminDishes — o catálogo em que os campos escolhem o prato) e
// "Configurações" (AdminMenuSettings — itens fixos, nutricionista e aviso).
export function AdminMenuManager() {
  const [section, setSection] = useState<Section>('cardapio');
  // catálogo de pratos (sql/029): as listas de escolha dos campos
  const { dishes, setDishes, reload: reloadDishes } = useDishes();

  return (
    <div className="stack">
      <div
        className="segmented segmented--wrap"
        role="group"
        aria-label="Partes do cardápio"
        style={{ maxWidth: 560 }}
      >
        {SECTIONS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={section === value}
            onClick={() => setSection(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* o planejador fica montado ao visitar "Pratos"/"Configurações": o que
          foi digitado e ainda não salvo continua lá na volta */}
      <div hidden={section !== 'cardapio'}>
        <AdminMenuPlanner
          dishes={dishes}
          active={section === 'cardapio'}
          // pratos novos digitados entraram no catálogo (backend)
          onSaved={reloadDishes}
        />
      </div>
      {section === 'pratos' && <AdminDishes dishes={dishes} onDishesChange={setDishes} />}
      {section === 'config' && <AdminMenuSettings />}
    </div>
  );
}

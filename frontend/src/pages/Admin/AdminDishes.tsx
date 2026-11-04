import { useState, type FormEvent } from 'react';
import { Check, Pencil, Plus, Search, TriangleAlert, UtensilsCrossed, X } from 'lucide-react';
import { Switch } from '../../components/Switch';
import { api, ApiError } from '../../lib/api';
import {
  categoryFlags,
  DISH_CATEGORIES,
  DISH_CATEGORY_LABELS,
  maxNameLength,
  normalizeDishName,
  usesLabel,
} from '../../lib/dishes';
import type { Dish, DishCategory } from '../../types';

type FlagKey = 'lactose' | 'gluten' | 'animal_origin';
type Flags = Record<FlagKey, boolean>;

const NO_FLAGS: Flags = { lactose: false, gluten: false, animal_origin: false };

const FLAG_LABELS: Record<FlagKey, string> = {
  lactose: 'Contém lácteos',
  gluten: 'Contém glúten',
  animal_origin: 'Adição de origem animal',
};

const FLAG_SHORT: Record<FlagKey, string> = {
  lactose: 'Lácteos',
  gluten: 'Glúten',
  animal_origin: 'Origem animal',
};

// body de POST/PATCH /dishes (camelCase): só as marcações que a seção declara
function flagsBody(category: DishCategory, flags: Flags) {
  const keys = categoryFlags(category);
  return {
    lactose: keys.includes('lactose') ? flags.lactose : false,
    gluten: keys.includes('gluten') ? flags.gluten : false,
    animalOrigin: keys.includes('animal_origin') ? flags.animal_origin : false,
  };
}

function FlagBoxes({
  idPrefix,
  category,
  flags,
  onChange,
}: {
  idPrefix: string;
  category: DishCategory;
  flags: Flags;
  onChange: (flags: Flags) => void;
}) {
  const keys = categoryFlags(category);
  if (keys.length === 0) return null;
  return (
    <div className="flag-fields">
      {keys.map((key) => (
        <label key={key} className="checkbox-field" htmlFor={`${idPrefix}-${key}`}>
          <input
            id={`${idPrefix}-${key}`}
            type="checkbox"
            checked={flags[key]}
            onChange={(e) => onChange({ ...flags, [key]: e.target.checked })}
          />
          {FLAG_LABELS[key]}
        </label>
      ))}
    </div>
  );
}

function errorText(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

interface Props {
  // catálogo carregado pelo pai (useDishes em AdminMenuManager), que também
  // alimenta as listas de escolha do cardápio
  dishes: Dish[];
  onDishesChange: (updater: (current: Dish[]) => Dish[]) => void;
}

/**
 * RF01/RF02 — catálogo de pratos (sql/029), separado nas seções do quadro do
 * RU: fixo, carne, guarnição, saladas e sobremesa. Cada prato guarda o
 * sim/não de lácteos, glúten e origem animal que o formulário do cardápio
 * preenche ao escolher o prato. Desativar tira o prato da lista de escolha
 * sem mudar os cardápios em que ele já saiu (eles guardam o texto).
 */
export function AdminDishes({ dishes, onDishesChange }: Props) {
  const [category, setCategory] = useState<DishCategory>('carne');
  const [name, setName] = useState('');
  const [flags, setFlags] = useState<Flags>(NO_FLAGS);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editFlags, setEditFlags] = useState<Flags>(NO_FLAGS);
  const [busyId, setBusyId] = useState<string | null>(null);

  function replace(dish: Dish) {
    // POST/PATCH não trazem a contagem de uso (só GET /dishes): mantém a que já tinha
    onDishesChange((current) =>
      current.map((d) => (d.id === dish.id ? { ...dish, uses: d.uses } : d))
    );
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const trimmed = name.trim().replace(/\s+/g, ' ');
    if (trimmed.length < 2) {
      setError('Informe o nome do prato.');
      return;
    }

    setCreating(true);
    try {
      const dish = await api.post<Dish>('/dishes', {
        category,
        name: trimmed,
        ...flagsBody(category, flags),
      });
      // prato desativado com o mesmo nome volta para a lista (o backend
      // reativa em vez de recusar): troca a linha em vez de duplicar
      const existed = dishes.some((d) => d.id === dish.id);
      onDishesChange((current) =>
        existed
          ? current.map((d) => (d.id === dish.id ? { ...dish, uses: d.uses } : d))
          : [...current, dish]
      );
      setName('');
      setFlags(NO_FLAGS);
      setSuccess(
        existed
          ? `“${dish.name}” estava desativado e voltou para a lista de ${DISH_CATEGORY_LABELS[dish.category]}.`
          : `“${dish.name}” cadastrado em ${DISH_CATEGORY_LABELS[dish.category]}.`
      );
    } catch (err) {
      setError(errorText(err, 'Não foi possível cadastrar o prato.'));
    } finally {
      setCreating(false);
    }
  }

  function startEdit(dish: Dish) {
    setError(null);
    setSuccess(null);
    setEditingId(dish.id);
    setEditName(dish.name);
    setEditFlags({ lactose: dish.lactose, gluten: dish.gluten, animal_origin: dish.animal_origin });
  }

  async function saveEdit(dish: Dish) {
    const trimmed = editName.trim().replace(/\s+/g, ' ');
    if (trimmed.length < 2) {
      setError('Informe o nome do prato.');
      return;
    }
    setBusyId(dish.id);
    setError(null);
    try {
      const saved = await api.patch<Dish>(`/dishes/${dish.id}`, {
        name: trimmed,
        ...flagsBody(dish.category, editFlags),
      });
      replace(saved);
      setEditingId(null);
      setSuccess(`“${saved.name}” atualizado.`);
    } catch (err) {
      setError(errorText(err, 'Não foi possível salvar o prato.'));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleActive(dish: Dish) {
    setBusyId(dish.id);
    setError(null);
    setSuccess(null);
    try {
      const saved = await api.patch<Dish>(`/dishes/${dish.id}`, { active: !dish.active });
      replace(saved);
      setSuccess(
        saved.active
          ? `“${saved.name}” voltou para a lista.`
          : `“${saved.name}” saiu da lista de escolha.`
      );
    } catch (err) {
      setError(errorText(err, 'Não foi possível alterar o prato.'));
    } finally {
      setBusyId(null);
    }
  }

  const terms = normalizeDishName(query).split(' ').filter(Boolean);
  const visible = dishes
    .filter((d) => showInactive || d.active)
    .filter((d) => {
      const key = normalizeDishName(d.name);
      return terms.every((t) => key.includes(t));
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const inactiveCount = dishes.filter((d) => !d.active).length;
  const activeCount = dishes.length - inactiveCount;

  return (
    <div className="split">
      <form className="panel stack" onSubmit={handleCreate}>
        <h2>Cadastrar prato</h2>
        <p className="muted">
          Os pratos daqui aparecem na lista dos campos do cardápio, em “Uma refeição” e “Semana
          inteira”. Escolher um prato já marca lácteos, glúten e origem animal. Prato digitado no
          cardápio que não estava aqui entra sozinho ao salvar.
        </p>

        <div className="field">
          <label id="dish-form-category-label">Seção do quadro</label>
          <div
            className="segmented segmented--wrap"
            role="group"
            aria-labelledby="dish-form-category-label"
          >
            {DISH_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
              >
                {DISH_CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="dish-form-name">Nome do prato</label>
          <input
            id="dish-form-name"
            className="input"
            maxLength={maxNameLength(category)}
            placeholder={
              category === 'fixo'
                ? 'Ex.: Feijão preto'
                : category === 'carne'
                  ? 'Ex.: Frango assado c/ ervas'
                  : category === 'guarnicao'
                    ? 'Ex.: Polenta tradicional'
                    : category === 'salada'
                      ? 'Ex.: 2 opções'
                      : 'Ex.: Fruta da estação'
            }
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <FlagBoxes idPrefix="dish-form" category={category} flags={flags} onChange={setFlags} />
        </div>

        {error && (
          <p className="notice notice--error">
            <TriangleAlert size={18} />
            {error}
          </p>
        )}
        {success && <p className="notice notice--success">{success}</p>}

        <button type="submit" className="btn btn-primary btn-block" disabled={creating}>
          <Plus size={16} /> {creating ? 'Cadastrando…' : 'Cadastrar prato'}
        </button>
      </form>

      <div className="panel stack">
        <div className="panel-head">
          <h2>Pratos cadastrados</h2>
          <span className="muted small">
            {activeCount} na lista
            {inactiveCount > 0
              ? ` · ${inactiveCount} ${inactiveCount === 1 ? 'desativado' : 'desativados'}`
              : ''}
          </span>
        </div>

        <div className="dish-search">
          <Search size={16} aria-hidden="true" />
          <input
            className="input"
            type="search"
            aria-label="Buscar prato"
            placeholder="Buscar prato"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {inactiveCount > 0 && (
          <Switch
            id="dish-show-inactive"
            compact
            label="Mostrar desativados"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
        )}

        {dishes.length === 0 ? (
          <div className="empty-state">
            <UtensilsCrossed size={28} />
            <p>Nenhum prato cadastrado ainda.</p>
          </div>
        ) : visible.length === 0 ? (
          <p className="muted">Nenhum prato com “{query.trim()}”.</p>
        ) : (
          DISH_CATEGORIES.map((c) => {
            const items = visible.filter((d) => d.category === c);
            if (items.length === 0) return null;
            return (
              <section key={c} className="dish-group" aria-labelledby={`dish-group-${c}`}>
                <h3 id={`dish-group-${c}`} className="dish-group__title">
                  {DISH_CATEGORY_LABELS[c]} <span className="muted">· {items.length}</span>
                </h3>
                <ul className="dish-list">
                  {items.map((dish) => {
                    const editing = editingId === dish.id;
                    const busy = busyId === dish.id;
                    const contains = categoryFlags(dish.category).filter((k) => dish[k]);
                    return (
                      <li
                        key={dish.id}
                        className={`dish-row${dish.active ? '' : ' dish-row--inactive'}`}
                      >
                        {editing ? (
                          <div className="dish-row__edit stack--tight">
                            <input
                              className="input"
                              aria-label={`Nome — ${dish.name}`}
                              maxLength={maxNameLength(dish.category)}
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                            />
                            <FlagBoxes
                              idPrefix={`dish-edit-${dish.id}`}
                              category={dish.category}
                              flags={editFlags}
                              onChange={setEditFlags}
                            />
                            <div className="row row--wrap" style={{ gap: 'var(--space-2)' }}>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => saveEdit(dish)}
                              >
                                <Check size={14} /> {busy ? 'Salvando…' : 'Salvar'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setEditingId(null)}
                              >
                                <X size={14} /> Cancelar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="dish-row__main">
                              <span className="dish-row__name">{dish.name}</span>
                              {contains.length > 0 && (
                                <span className="dish-row__flags">
                                  {contains.map((k) => (
                                    <span key={k} className="flag-chip flag-chip--contains">
                                      {FLAG_SHORT[k]}
                                    </span>
                                  ))}
                                </span>
                              )}
                              {!dish.active && <span className="badge">Desativado</span>}
                              {usesLabel(dish.uses) && (
                                <span className="dish-row__uses">{usesLabel(dish.uses)}</span>
                              )}
                            </div>
                            <div className="dish-row__actions">
                              <button
                                type="button"
                                className="btn btn-sm btn-icon"
                                aria-label={`Editar ${dish.name}`}
                                onClick={() => startEdit(dish)}
                              >
                                <Pencil size={14} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={busy}
                                aria-label={`${dish.active ? 'Desativar' : 'Reativar'} ${dish.name}`}
                                onClick={() => toggleActive(dish)}
                              >
                                {dish.active ? 'Desativar' : 'Reativar'}
                              </button>
                            </div>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}

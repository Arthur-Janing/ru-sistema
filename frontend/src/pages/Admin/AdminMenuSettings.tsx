import { useEffect, useState, type FormEvent } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useDishes } from '../../hooks/useDishes';
import { api, ApiError } from '../../lib/api';
import { activeNamesByUse } from '../../lib/dishes';
import type { MenuSettings } from '../../types';
import { FixedItemsCatalog } from './FixedItemsField';

const MAX_FIXED_ITEMS = 20;

// RF01/RF02 — o que aparece em todo dia do cardápio público e no topo dele:
// itens fixos (arroz, feijão, proteína vegetal...), nutricionista
// responsável (nome + CRN) e o aviso "cardápio sujeito a alteração".
// GET /menu/settings é público; PUT só admin.
export function AdminMenuSettings() {
  const [fixedItemsText, setFixedItemsText] = useState('');
  const [nutritionist, setNutritionist] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  // seção "Fixo" do catálogo de pratos: marcar em vez de digitar
  const { dishes } = useDishes();
  const fixedCatalog = activeNamesByUse(dishes, 'fixo');

  useEffect(() => {
    let cancelled = false;
    api
      .get<MenuSettings>('/menu/settings')
      .then((data) => {
        if (cancelled) return;
        setFixedItemsText(data.fixedItems.join('\n'));
        setNutritionist(data.nutritionist);
        setNotice(data.notice);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'Não foi possível carregar as configurações'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const fixedItems = fixedItemsText
      .split('\n')
      .map((item) => item.trim())
      .filter((item) => item !== '');

    if (fixedItems.length > MAX_FIXED_ITEMS) {
      setError(`No máximo ${MAX_FIXED_ITEMS} itens fixos.`);
      return;
    }

    setSaving(true);
    try {
      const saved = await api.put<MenuSettings>('/menu/settings', {
        fixedItems,
        nutritionist: nutritionist.trim(),
        notice: notice.trim(),
      });
      setFixedItemsText(saved.fixedItems.join('\n'));
      setNutritionist(saved.nutritionist);
      setNotice(saved.notice);
      setSuccess('Configurações do cardápio salvas.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="stack--tight" aria-busy="true">
        <div className="skeleton" style={{ height: 120 }} />
      </div>
    );
  }

  return (
    <form className="panel stack" onSubmit={handleSubmit} style={{ maxWidth: 640 }}>
      <h2>Configurações do cardápio</h2>

      <div className="field">
        <label htmlFor="menu-settings-fixed">Itens fixos (um por linha)</label>
        <textarea
          id="menu-settings-fixed"
          className="input"
          rows={5}
          value={fixedItemsText}
          onChange={(e) => setFixedItemsText(e.target.value)}
        />
        <FixedItemsCatalog
          value={fixedItemsText}
          onChange={setFixedItemsText}
          items={fixedCatalog}
          label="lista padrão"
        />
        <span className="field__hint">
          Aparecem em todas as refeições do cardápio público, antes do prato principal. Ex.: arroz
          branco, arroz integral, feijão, proteína vegetal. Para trocar a lista só em uma refeição
          (feijão preto, sem arroz integral, nada no café), desmarque ou acrescente nos itens fixos
          ao cadastrar a refeição ou a semana — eles já vêm marcados com esta lista.
        </span>
      </div>

      <div className="field">
        <label htmlFor="menu-settings-nutritionist">Nutricionista responsável</label>
        <input
          id="menu-settings-nutritionist"
          className="input"
          maxLength={120}
          placeholder="Nome e CRN"
          value={nutritionist}
          onChange={(e) => setNutritionist(e.target.value)}
        />
      </div>

      <div className="field">
        <label htmlFor="menu-settings-notice">Aviso no topo do cardápio</label>
        <input
          id="menu-settings-notice"
          className="input"
          maxLength={300}
          placeholder="Ex.: Cardápio sujeito a alteração."
          value={notice}
          onChange={(e) => setNotice(e.target.value)}
        />
      </div>

      {error && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}
      {success && <p className="notice notice--success">{success}</p>}

      <button type="submit" className="btn btn-primary" disabled={saving}>
        {saving ? 'Salvando…' : 'Salvar configurações'}
      </button>
    </form>
  );
}

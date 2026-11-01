import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Save, TriangleAlert } from 'lucide-react';
import { Switch } from '../../components/Switch';
import { api, ApiError } from '../../lib/api';
import type { CommentTheme } from '../../types';

// "fria, frio, gelad" → ['fria', 'frio', 'gelad'] (o backend normaliza)
const toList = (text: string) =>
  text
    .split(/[,;\n]/)
    .map((k) => k.trim())
    .filter(Boolean);

// RF08/RF09 — temas dos comentários e as palavras que os identificam. Cada
// palavra casa com o começo de uma palavra do comentário, sem acento:
// "salgad" pega "salgado" e "salgada"; frases como "sem sal" também valem.
export function AdminCommentThemes() {
  const [themes, setThemes] = useState<CommentTheme[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [newLabel, setNewLabel] = useState('');
  const [newKeywords, setNewKeywords] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<CommentTheme[]>('/comment-themes')
      .then(setThemes)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os temas.')
      );
  }, []);

  function replace(theme: CommentTheme) {
    setThemes((list) => list?.map((t) => (t.id === theme.id ? theme : t)) ?? list);
    setDrafts((d) => {
      const next = { ...d };
      delete next[theme.id];
      return next;
    });
  }

  async function patch(id: string, body: Partial<Pick<CommentTheme, 'keywords' | 'active'>>) {
    setBusy(id);
    setError(null);
    try {
      replace(await api.patch<CommentTheme>(`/comment-themes/${id}`, body));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar o tema.');
    } finally {
      setBusy(null);
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy('novo');
    setError(null);
    try {
      const theme = await api.post<CommentTheme>('/comment-themes', {
        label: newLabel,
        keywords: toList(newKeywords),
      });
      setThemes((list) => [...(list ?? []), theme]);
      setNewLabel('');
      setNewKeywords('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível criar o tema.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel stack" aria-labelledby="temas-editor-titulo">
      <div className="panel-head">
        <h2 id="temas-editor-titulo">Temas dos comentários</h2>
        <span className="muted small">aparecem no Dashboard</span>
      </div>
      <p className="muted">
        Cada palavra casa com o começo de uma palavra do comentário, sem acento: “salgad” pega
        “salgado” e “salgada”; frases como “sem sal” também valem. Palavra curta que começa outras
        (“dura” → “durante”) entra como frase (“carne dura”). Não entende negação: “não estava frio”
        conta como temperatura.
      </p>

      {error && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      {!themes ? (
        !error && <div className="skeleton" style={{ height: 120 }} aria-busy="true" />
      ) : (
        <ul className="list-plain">
          {themes.map((t) => {
            const draft = drafts[t.id] ?? t.keywords.join(', ');
            const dirty = draft !== t.keywords.join(', ');
            return (
              <li key={t.id} className="stack--tight">
                <div className="row row--between row--wrap">
                  <strong className={t.active ? undefined : 'muted'}>{t.label}</strong>
                  <Switch
                    id={`tema-ativo-${t.id}`}
                    compact
                    checked={t.active}
                    disabled={busy === t.id}
                    onChange={(e) => patch(t.id, { active: e.target.checked })}
                    label="Ativo"
                    aria-label={`Tema ${t.label} ativo`}
                  />
                </div>
                <div className="row row--wrap">
                  <label className="visually-hidden" htmlFor={`tema-${t.id}`}>
                    Palavras do tema {t.label}
                  </label>
                  <input
                    id={`tema-${t.id}`}
                    className="input themes-editor__input"
                    value={draft}
                    disabled={!t.active}
                    onChange={(e) => setDrafts((d) => ({ ...d, [t.id]: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={!dirty || busy === t.id}
                    onClick={() => patch(t.id, { keywords: toList(draft) })}
                  >
                    <Save size={16} /> Salvar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <form className="stack--tight" onSubmit={create}>
        <strong>Novo tema</strong>
        <div className="row row--wrap">
          <label className="visually-hidden" htmlFor="tema-novo-nome">
            Nome do novo tema
          </label>
          <input
            id="tema-novo-nome"
            className="input"
            placeholder="Nome (ex.: Bebidas)"
            maxLength={40}
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
          />
          <label className="visually-hidden" htmlFor="tema-novo-palavras">
            Palavras do novo tema
          </label>
          <input
            id="tema-novo-palavras"
            className="input themes-editor__input"
            placeholder="Palavras separadas por vírgula (ex.: suco, refrigerante, café)"
            value={newKeywords}
            onChange={(e) => setNewKeywords(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-sm btn-primary"
            disabled={
              busy === 'novo' || newLabel.trim().length < 2 || toList(newKeywords).length === 0
            }
          >
            <Plus size={16} /> Criar tema
          </button>
        </div>
      </form>
    </section>
  );
}

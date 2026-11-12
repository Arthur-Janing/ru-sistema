// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportTreatment } from '../../types';
import { PublicResponseEditor } from './PublicResponseEditor';

// RF08 — resposta pública da denúncia e publicação no mural.

const patch = vi.fn();
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { patch: (...args: unknown[]) => patch(...args) },
}));

function treatment(overrides: Partial<ReportTreatment> = {}): ReportTreatment {
  return {
    status: 'resolvida',
    note: null,
    updatedAt: null,
    updatedByName: null,
    number: 42,
    priority: 'media',
    category: 'higiene',
    assignee: null,
    firstActionAt: null,
    resolvedAt: '2026-10-22T13:00:00Z',
    publicResponse: null,
    publicResponseAt: null,
    onMural: false,
    ...overrides,
  };
}

describe('PublicResponseEditor', () => {
  beforeEach(() => patch.mockReset());
  afterEach(cleanup);

  it('salva a resposta e publica no mural uma denúncia resolvida', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    patch.mockResolvedValue({
      publicResponse: 'Trocamos o balcão.',
      publicResponseAt: '2026-10-22T14:00:00Z',
      publicSummary: 'Comida fria no balcão.',
      onMural: true,
    });
    render(<PublicResponseEditor evaluationId="ev-1" treatment={treatment()} onSaved={onSaved} />);

    await user.type(
      screen.getByLabelText('O que foi relatado (resumo público)'),
      'Comida fria no balcão.'
    );
    await user.type(screen.getByLabelText('Resposta para quem denunciou'), 'Trocamos o balcão.');
    await user.click(screen.getByLabelText(/Publicar no mural/));
    await user.click(screen.getByRole('button', { name: 'Salvar resposta' }));

    expect(patch).toHaveBeenCalledWith('/evaluations/ev-1/public-response', {
      response: 'Trocamos o balcão.',
      summary: 'Comida fria no balcão.',
      mural: true,
    });
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ onMural: true }));
  });

  it('não publica no mural sem dizer o que foi relatado', async () => {
    const user = userEvent.setup();
    render(<PublicResponseEditor evaluationId="ev-1" treatment={treatment()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText('Resposta para quem denunciou'), 'Trocamos o balcão.');
    await user.click(screen.getByLabelText(/Publicar no mural/));
    await user.click(screen.getByRole('button', { name: 'Salvar resposta' }));

    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Escreva o que foi relatado');
  });

  it('o texto do relato serve de ponto de partida para o resumo', async () => {
    const user = userEvent.setup();
    render(
      <PublicResponseEditor
        evaluationId="ev-1"
        treatment={treatment()}
        comment="  Achei um fio de cabelo na salada.  "
        onSaved={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Usar o texto do relato para revisar' }));
    expect(
      screen.getByLabelText<HTMLTextAreaElement>('O que foi relatado (resumo público)').value
    ).toBe('Achei um fio de cabelo na salada.');
  });

  it('denúncia ainda aberta não vai para o mural', () => {
    render(
      <PublicResponseEditor
        evaluationId="ev-1"
        treatment={treatment({ status: 'em_apuracao' })}
        onSaved={vi.fn()}
      />
    );
    expect(screen.getByLabelText<HTMLInputElement>(/Publicar no mural/).disabled).toBe(true);
    expect(screen.getByText('O mural é só para denúncias já resolvidas.')).toBeTruthy();
  });

  it('resolvida sem resposta: o mural espera o texto, e há um texto sugerido pela categoria', async () => {
    const user = userEvent.setup();
    render(<PublicResponseEditor evaluationId="ev-1" treatment={treatment()} onSaved={vi.fn()} />);
    const mural = screen.getByLabelText<HTMLInputElement>(/Publicar no mural/);
    expect(mural.disabled).toBe(true);
    expect(screen.getByText('Escreva a resposta para poder publicar no mural.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Usar texto sugerido/ }));
    // categoria higiene
    expect(
      screen.getByLabelText<HTMLTextAreaElement>('Resposta para quem denunciou').value
    ).toMatch(/higienização de bandejas/);
    expect(mural.disabled).toBe(false);
    expect(screen.queryByRole('button', { name: /Usar texto sugerido/ })).toBeNull();
  });

  it('reaberta que estava no mural: salvar a resposta não pede o mural (o backend recusaria)', async () => {
    const user = userEvent.setup();
    patch.mockResolvedValue({
      publicResponse: 'Trocamos o balcão de novo.',
      publicResponseAt: '2026-10-23T14:00:00Z',
      onMural: false,
    });
    render(
      <PublicResponseEditor
        evaluationId="ev-1"
        treatment={treatment({
          status: 'em_apuracao',
          publicResponse: 'Trocamos o balcão.',
          onMural: true,
        })}
        onSaved={vi.fn()}
      />
    );
    expect(screen.getByText(/Fora do mural enquanto a denúncia estiver em aberto/)).toBeTruthy();

    const field = screen.getByLabelText('Resposta para quem denunciou');
    await user.clear(field);
    await user.type(field, 'Trocamos o balcão de novo.');
    await user.click(screen.getByRole('button', { name: 'Salvar resposta' }));

    expect(patch).toHaveBeenCalledWith('/evaluations/ev-1/public-response', {
      response: 'Trocamos o balcão de novo.',
      summary: null,
      mural: false,
    });
  });

  it('avisa quem usa que há texto não salvo', async () => {
    const user = userEvent.setup();
    const onDirtyChange = vi.fn();
    render(
      <PublicResponseEditor
        evaluationId="ev-1"
        treatment={treatment()}
        onSaved={vi.fn()}
        onDirtyChange={onDirtyChange}
      />
    );
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    await user.type(screen.getByLabelText('Resposta para quem denunciou'), 'Ok');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  it('sem mudança, não deixa salvar', () => {
    render(
      <PublicResponseEditor
        evaluationId="ev-1"
        treatment={treatment({ publicResponse: 'Ok', onMural: true })}
        onSaved={vi.fn()}
      />
    );
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Salvar resposta' }).disabled
    ).toBe(true);
  });
});

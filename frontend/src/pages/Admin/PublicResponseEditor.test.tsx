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
      onMural: true,
    });
    render(<PublicResponseEditor evaluationId="ev-1" treatment={treatment()} onSaved={onSaved} />);

    await user.type(screen.getByLabelText('Resposta para quem denunciou'), 'Trocamos o balcão.');
    await user.click(screen.getByLabelText(/Publicar no mural/));
    await user.click(screen.getByRole('button', { name: 'Salvar resposta' }));

    expect(patch).toHaveBeenCalledWith('/evaluations/ev-1/public-response', {
      response: 'Trocamos o balcão.',
      mural: true,
    });
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ onMural: true }));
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

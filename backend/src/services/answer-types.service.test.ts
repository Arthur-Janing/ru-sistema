import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createOption, deleteOption, updateOption } from './answer-types.service';

// RF05/RF12 — regras das opções de um tipo de resposta que dependem das
// outras opções do mesmo tipo: texto repetido e mínimo de opções ativas
// (um tipo com uma opção só, ou nenhuma, travava o formulário). Mocka só a
// borda com o Supabase: cada .maybeSingle() devolve o próximo resultado da
// fila, e insert/update/delete sem select resolvem com `write`.

const mocks = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
  write: vi.fn(),
  // [tabela, método] de cada insert/update/delete
  writes: [] as [string, string][],
}));

vi.mock('../lib/supabase', () => {
  function builder(table: string) {
    const b: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'order']) b[method] = () => b;
    for (const method of ['insert', 'update', 'delete']) {
      b[method] = () => {
        mocks.writes.push([table, method]);
        return b;
      };
    }
    b.maybeSingle = () => mocks.maybeSingle();
    b.then = (resolve: (v: unknown) => unknown) => Promise.resolve(mocks.write()).then(resolve);
    return b;
  }
  return { supabase: { from: (table: string) => builder(table) } };
});

function option(id: string, label: string, active = true) {
  return {
    id,
    answer_type_id: 't-1',
    value: id,
    label,
    score: 1,
    negative: false,
    position: 10,
    active,
  };
}

// tipo como o PostgREST devolve (answer_types + answer_options embutidas)
function typeRow(options: ReturnType<typeof option>[]) {
  return { id: 't-1', code: 'sim_nao', name: 'Sim / Não', position: 10, answer_options: options };
}

const SIM_NAO = typeRow([option('o-sim', 'Sim'), option('o-nao', 'Não')]);
const TRES = typeRow([option('o-a', 'Pouca'), option('o-b', 'Boa'), option('o-c', 'Muita')]);

beforeEach(() => {
  mocks.maybeSingle.mockReset();
  mocks.write.mockReset().mockReturnValue({ data: null, error: null });
  mocks.writes = [];
});

describe('createOption', () => {
  it('recusa texto igual ao de outra opção do tipo (sem diferenciar maiúsculas)', async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: SIM_NAO, error: null });

    await expect(
      createOption('t-1', { label: 'sim', score: 1, negative: false })
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.writes).toEqual([]);
  });

  it('cria a opção quando o texto é novo', async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: SIM_NAO, error: null })
      .mockResolvedValueOnce({ data: SIM_NAO, error: null });

    await createOption('t-1', { label: 'Talvez', score: 0.5, negative: false });
    expect(mocks.writes).toEqual([['answer_options', 'insert']]);
  });
});

describe('updateOption', () => {
  it('não deixa desativar uma opção se sobrarem menos de 2 ativas', async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { answer_type_id: 't-1' }, error: null })
      .mockResolvedValueOnce({ data: SIM_NAO, error: null });

    await expect(updateOption('o-sim', { active: false })).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/2 opções ativas/),
    });
    expect(mocks.writes).toEqual([]);
  });

  it('desativa quando ainda sobram 2 ativas', async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { answer_type_id: 't-1' }, error: null })
      .mockResolvedValueOnce({ data: TRES, error: null })
      .mockResolvedValueOnce({ data: { answer_type_id: 't-1' }, error: null })
      .mockResolvedValueOnce({ data: TRES, error: null });

    await updateOption('o-a', { active: false });
    expect(mocks.writes).toEqual([['answer_options', 'update']]);
  });

  it('recusa renomear para o texto de outra opção', async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { answer_type_id: 't-1' }, error: null })
      .mockResolvedValueOnce({ data: SIM_NAO, error: null });

    await expect(updateOption('o-nao', { label: 'SIM' })).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(mocks.writes).toEqual([]);
  });

  it('mudar só a pontuação não consulta as outras opções', async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { answer_type_id: 't-1' }, error: null })
      .mockResolvedValueOnce({ data: SIM_NAO, error: null });

    await updateOption('o-sim', { score: 2 });
    expect(mocks.writes).toEqual([['answer_options', 'update']]);
    expect(mocks.maybeSingle).toHaveBeenCalledTimes(2); // update + recarga do tipo
  });
});

describe('deleteOption', () => {
  it('não apaga uma opção ativa se sobrarem menos de 2 ativas', async () => {
    const umaInativa = typeRow([
      option('o-a', 'Pouca'),
      option('o-b', 'Boa'),
      option('o-c', 'Muita', false),
    ]);
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { answer_type_id: 't-1' }, error: null })
      .mockResolvedValueOnce({ data: umaInativa, error: null });

    await expect(deleteOption('o-a')).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.writes).toEqual([]);
  });

  it('apaga a opção e devolve o tipo recarregado', async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { answer_type_id: 't-1' }, error: null })
      .mockResolvedValueOnce({ data: TRES, error: null })
      .mockResolvedValueOnce({ data: SIM_NAO, error: null });

    const result = await deleteOption('o-c');
    expect(mocks.writes).toEqual([['answer_options', 'delete']]);
    expect(result.id).toBe('t-1');
  });
});

import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  CONTRACT_TYPE_META,
  createEmployeeObject,
} from '../../constants/wfmRules';
import type { ContractType, Employee, ScaleRecord } from '../../types/wfm';
import {
  Field,
  Notice,
  StepHeading,
  cardClass,
  headCellClass,
  inputClass,
  linkButtonClass,
  primaryButtonClass,
} from './ui';

interface TeamStepProps {
  scale: ScaleRecord;
  onUpdateScale: (updater: (prev: ScaleRecord) => ScaleRecord) => void;
}

const CONTRACT_LABELS: Record<ContractType, string> = {
  clt: 'CLT',
  part_time: 'Tempo parcial',
  intern: 'Estagiário',
  apprentice: 'Jovem aprendiz',
};

/** Maior número já usado nas matrículas automáticas, para nunca repetir. */
function getLastCodeNumber(employees: Employee[]): number {
  return employees.reduce((max, e) => {
    const match = /^MAT-(\d+)$/.exec(e.employeeCode ?? '');
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
}

function findDuplicateNames(employees: Employee[]): string[] {
  const seen = new Map<string, number>();
  employees.forEach((e) => {
    const name = e.name.trim();
    if (name) seen.set(name, (seen.get(name) ?? 0) + 1);
  });
  return [...seen].filter(([, count]) => count > 1).map(([name]) => name);
}

export const TeamStep: React.FC<TeamStepProps> = ({ scale, onUpdateScale }) => {
  const [names, setNames] = useState('');
  const [role, setRole] = useState('');
  const [asList, setAsList] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const duplicates = findDuplicateNames(scale.employees);

  const updateEmployee = (id: string, changes: Partial<Employee>) =>
    onUpdateScale((prev) => ({
      ...prev,
      employees: prev.employees.map((e) =>
        e.id === id ? { ...e, ...changes } : e
      ),
    }));

  const addPeople = (event: React.FormEvent) => {
    event.preventDefault();
    const list = names
      .split('\n')
      .map((n) => n.trim())
      .filter(Boolean);
    if (list.length === 0) return;
    onUpdateScale((prev) => ({
      ...prev,
      employees: [
        ...prev.employees,
        ...list.map((name, i) => ({
          ...createEmployeeObject(
            getLastCodeNumber(prev.employees) + i,
            prev.defaultSalary,
            role.trim() || 'Operacional'
          ),
          name,
          admissionDate: undefined,
        })),
      ],
    }));
    setNames('');
  };

  const removeEmployee = (id: string) => {
    onUpdateScale((prev) => ({
      ...prev,
      employees: prev.employees.filter((e) => e.id !== id),
      absences: (prev.absences ?? []).filter((a) => a.employeeId !== id),
    }));
    setRemovingId(null);
  };

  return (
    <div className="space-y-5">
      <StepHeading
        title="Quem trabalha nesta escala?"
        hint="Inclua todas as pessoas que podem ser escaladas no mês."
      />

      <form onSubmit={addPeople} className={`${cardClass} space-y-3`}>
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <Field
            label={asList ? 'Nomes, um por linha' : 'Nome'}
            className="flex-1"
          >
            {asList ? (
              <textarea
                rows={5}
                value={names}
                onChange={(e) => setNames(e.target.value)}
                placeholder={'Ana Souza\nBruno Lima'}
                className={inputClass}
              />
            ) : (
              <input
                value={names}
                onChange={(e) => setNames(e.target.value)}
                placeholder="Ex.: Ana Souza"
                className={inputClass}
              />
            )}
          </Field>
          <Field label="Cargo" className="sm:w-52">
            <input
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Ex.: Atendente"
              className={inputClass}
            />
          </Field>
          <button
            type="submit"
            disabled={!names.trim()}
            className={primaryButtonClass}
          >
            <Plus className="w-4 h-4" />
            Adicionar
          </button>
        </div>
        <button
          type="button"
          onClick={() => setAsList((v) => !v)}
          className={linkButtonClass}
        >
          {asList ? 'Adicionar uma pessoa por vez' : 'Colar uma lista de nomes'}
        </button>
      </form>

      {scale.employees.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
          Nenhuma pessoa adicionada ainda.
        </p>
      ) : (
        <div className={`${cardClass} overflow-x-auto`}>
          <table className="w-full min-w-[620px]">
            <thead>
              <tr>
                <th className={headCellClass}>
                  Nome ({scale.employees.length})
                </th>
                <th className={headCellClass}>Cargo</th>
                <th className={headCellClass}>Contrato</th>
                <th className={headCellClass}>
                  <span className="sr-only">Remover</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {scale.employees.map((emp) => (
                <tr
                  key={emp.id}
                  className="border-t border-slate-100 dark:border-slate-800"
                >
                  <td className="px-2 py-2">
                    <input
                      aria-label="Nome"
                      value={emp.name}
                      onChange={(e) =>
                        updateEmployee(emp.id, { name: e.target.value })
                      }
                      className={`${inputClass} w-full`}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      aria-label={`Cargo de ${emp.name}`}
                      value={emp.role}
                      onChange={(e) =>
                        updateEmployee(emp.id, { role: e.target.value })
                      }
                      className={`${inputClass} w-full`}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <select
                      aria-label={`Contrato de ${emp.name}`}
                      value={emp.contractType || 'clt'}
                      onChange={(e) => {
                        const contractType = e.target.value as ContractType;
                        updateEmployee(emp.id, {
                          contractType,
                          ...(CONTRACT_TYPE_META[contractType].allowNightShift
                            ? {}
                            : { restrictNightShift: true }),
                        });
                      }}
                      className={`${inputClass} w-full`}
                    >
                      {Object.entries(CONTRACT_LABELS).map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">
                    {removingId === emp.id ? (
                      <span className="inline-flex items-center gap-3 text-sm">
                        <button
                          type="button"
                          onClick={() => removeEmployee(emp.id)}
                          className="font-semibold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                        >
                          Remover
                        </button>
                        <button
                          type="button"
                          onClick={() => setRemovingId(null)}
                          className="text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Remover ${emp.name}`}
                        onClick={() => setRemovingId(emp.id)}
                        className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {duplicates.length > 0 && (
        <Notice tone="warning">
          Há mais de uma pessoa com o nome {duplicates.join(', ')}. Se for a
          mesma, remova a repetida; se não, inclua o sobrenome.
        </Notice>
      )}

      {scale.employees.length > 0 && (
        <details className={cardClass}>
          <summary className="cursor-pointer text-sm font-semibold text-slate-800 dark:text-slate-100">
            Matrícula, admissão e desligamento (opcional)
          </summary>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Quem entra ou sai no meio do mês só é escalado no período de
            contrato. Se alguém saiu, informe o último dia em vez de remover:
            assim o histórico do mês continua certo.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[620px]">
              <thead>
                <tr>
                  <th className={headCellClass}>Nome</th>
                  <th className={headCellClass}>Matrícula</th>
                  <th className={headCellClass}>Admissão</th>
                  <th className={headCellClass}>Último dia de trabalho</th>
                </tr>
              </thead>
              <tbody>
                {scale.employees.map((emp) => (
                  <tr
                    key={emp.id}
                    className="border-t border-slate-100 dark:border-slate-800"
                  >
                    <td className="px-2 py-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                      {emp.name}
                    </td>
                    <td className="px-2 py-2">
                      <input
                        aria-label={`Matrícula de ${emp.name}`}
                        value={emp.employeeCode ?? ''}
                        onChange={(e) =>
                          updateEmployee(emp.id, { employeeCode: e.target.value })
                        }
                        className={`${inputClass} w-32`}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="date"
                        aria-label={`Admissão de ${emp.name}`}
                        value={emp.admissionDate ?? ''}
                        onChange={(e) =>
                          updateEmployee(emp.id, {
                            admissionDate: e.target.value || undefined,
                          })
                        }
                        className={inputClass}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="date"
                        aria-label={`Último dia de trabalho de ${emp.name}`}
                        value={emp.terminationDate ?? ''}
                        min={emp.admissionDate}
                        onChange={(e) =>
                          updateEmployee(emp.id, {
                            terminationDate: e.target.value || undefined,
                          })
                        }
                        className={inputClass}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
};

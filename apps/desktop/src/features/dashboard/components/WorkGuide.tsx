import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../../design-system/primitives/Icon';
import {
  canViewNavigationItem,
  primaryNavigation,
  settingsNavigation,
} from '../../../shared/constants/navigation';
import type { Session } from '../../auth/types/auth.types';
import styles from '../styles/dashboard.module.css';

const instructions: Record<string, string> = {
  '/configuracoes':
    'Confira os acessos da equipe e prepare uma cópia de segurança antes de iniciar os atendimentos.',
  '/pacientes':
    'Pesquise pelo nome antes de cadastrar. Confira a identidade e os vínculos com a equipe.',
  '/agenda': 'Localize o horário e confira o paciente e o profissional antes do atendimento.',
  '/prontuario': 'Selecione o paciente, revise o resumo clínico e consulte as últimas evoluções.',
  '/documentos':
    'Confira o paciente, a finalidade e o destinatário antes de compartilhar um documento.',
  '/financeiro':
    'Confira os recebimentos e compare os valores pendentes com os lançamentos do mês.',
  '/relatorios': 'Escolha o período e confira os indicadores disponíveis para seu cargo.',
};

export function WorkGuide({ session, firstVisit }: { session: Session; firstVisit: boolean }) {
  const [selected, setSelected] = useState('');
  const options = [...primaryNavigation, settingsNavigation].filter(
    (item) =>
      instructions[item.path] &&
      canViewNavigationItem(session.user.role, item.path, session.localRole),
  );
  const preferred = firstVisit ? ['/configuracoes', '/pacientes'] : ['/agenda', '/prontuario'];
  const current =
    [selected, ...preferred]
      .map((path) => options.find((item) => item.path === path))
      .find(Boolean) ?? options[0];
  if (!current)
    return (
      <p role="status" className={styles.state}>
        Seu cargo ainda não tem módulos disponíveis. Solicite acesso à administração da clínica.
      </p>
    );
  return (
    <section className={styles.guide} aria-label="Guia de trabalho">
      <div className={styles.choices}>
        <h2>Por onde começar?</h2>
        <div role="group" aria-label="Escolha uma tarefa">
          {options.map((item) => (
            <button
              type="button"
              key={item.path}
              aria-pressed={current === item}
              onClick={() => {
                setSelected(item.path);
              }}
            >
              <Icon name={item.icon} size={16} />
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.next} aria-live="polite">
        <strong>{current.description}</strong>
        <p key={current.path}>{instructions[current.path]}</p>
        <Link to={current.path}>
          Abrir {current.label} <Icon name="chevron-right" size={16} />
        </Link>
      </div>
    </section>
  );
}

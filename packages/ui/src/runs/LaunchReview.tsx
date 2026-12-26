import { t } from '@orquestador/editor';
import type { InputItem } from './RunDialog';
import type { LaunchProblem } from './launchProblems';
import type { LaunchDraft } from './useLaunchRepair';

export interface LaunchReview {
  draft: LaunchDraft | undefined;
  missing: InputItem[];
  issues: LaunchProblem[] | undefined;
  checking: boolean;
  error: string | undefined;
  visit: (issue: LaunchProblem, draft: LaunchDraft) => void;
}

export function LaunchIssues({ issues, disabled, visit }: { issues: LaunchProblem[]; disabled: boolean; visit: (p: LaunchProblem) => void }) {
  const errors = issues.filter(p => p.severity === 'error').length;
  const warnings = issues.length - errors;
  return (
    <div className="orq-launch-review">
      <strong role="status">{t(errors === 1 ? 'rundlg.blockingOne' : 'rundlg.blockingMany', { n: errors })} · {t(warnings === 1 ? 'rundlg.warningOne' : 'rundlg.warningMany', { n: warnings })}</strong>
      {issues.map((p, index) => {
        const action = index === 0 && errors > 0 ? t('rundlg.first') : t('rundlg.issue');
        return (
          <div className={`orq-launch-issue is-${p.severity}`} key={index}>
            <div>
              <strong><b>{t(p.severity === 'error' ? 'rundlg.error' : 'rundlg.warning')}</b> · {p.location}</strong>
              <span>{p.message}</span>
            </div>
            <button type="button" className="orq-btn orq-btn--small" aria-label={`${action} · ${p.location} · ${p.message}`} disabled={disabled} onClick={() => visit(p)}>
              {action}
            </button>
          </div>
        );
      })}
    </div>
  );
}

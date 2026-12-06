// Settings → 账号 → 档位: what the signed-in person pays for (hub/plans.ts, from hub_me): their plan, the trial while
// it lasts, how much their cloud space keeps and on how many devices a project is edited at once. Nothing is bought
// here yet.
import { Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip } from '../ui/chip';
import { size } from './imports';

export type HubPlan = { plan: 'free' | 'plus' | 'pro' | 'studio'; trial: string | null; until: string | null; quota: number; devices: number };

const names = { free: 'plan.name_free', plus: 'plan.name_plus', pro: 'plan.name_pro', studio: 'plan.name_studio' } as const satisfies Record<
  HubPlan['plan'],
  string
>;
const daysLeft = (iso: string) => Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));

export function PlanSection(props: { Row: (p: { title: string; body?: string; children?: JSX.Element }) => JSX.Element; plan: () => HubPlan | undefined }) {
  const Row = props.Row;
  const p = props.plan;
  return (
    <>
      {p() ? (
        <Row title={tr('plan.title')} body={tr('plan.body')}>
          <View class="gap-(--space-2)" testID="plan">
            <View class="flex-row flex-wrap items-center gap-(--space-2)">
              <Chip label={tr(names[p()!.plan])} icon="badge-check" tone="primary" testID="plan-name" />
              {p()!.trial ? <Chip label={tr('plan.trial', { days: daysLeft(p()!.trial!) })} icon="clock" testID="plan-trial" /> : null}
            </View>
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="plan-line">
              {tr('plan.line', { quota: size(p()!.quota), devices: p()!.devices })}
            </Text>
            {p()!.plan === 'free' ? (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('plan.free_note')}</Text>
            ) : null}
          </View>
        </Row>
      ) : null}
    </>
  );
}

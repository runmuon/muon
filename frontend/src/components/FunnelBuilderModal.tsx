import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { Input, Select, Field } from './ui/Input';
import { useCreateFunnel, type CreateFunnelBody } from '@/api/hooks';

interface StepDraft {
  name: string;
  kind: 'pageview' | 'event';
  matchValue: string;
}

const emptyStep = (): StepDraft => ({ name: '', kind: 'pageview', matchValue: '' });

export function FunnelBuilderModal({
  projectId,
  open,
  onClose,
  onCreated,
}: {
  projectId: string;
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [steps, setSteps] = useState<StepDraft[]>([
    { name: 'Landing', kind: 'pageview', matchValue: '/' },
    { name: 'Signup', kind: 'event', matchValue: 'signup_completed' },
  ]);
  const create = useCreateFunnel(projectId);

  const reset = () => {
    setName('');
    setSteps([
      { name: 'Landing', kind: 'pageview', matchValue: '/' },
      { name: 'Signup', kind: 'event', matchValue: 'signup_completed' },
    ]);
    create.reset();
  };

  const setStep = (i: number, patch: Partial<StepDraft>) =>
    setSteps((s) => s.map((st, idx) => (idx === i ? { ...st, ...patch } : st)));

  const valid =
    name.trim().length > 0 &&
    steps.length >= 2 &&
    steps.every((s) => s.name.trim() && s.matchValue.trim());

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const body: CreateFunnelBody = {
      name: name.trim(),
      steps: steps.map((s) => ({ name: s.name.trim(), kind: s.kind, matchValue: s.matchValue.trim() })),
    };
    const res = await create.mutateAsync(body);
    reset();
    onClose();
    onCreated(res.id);
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Create funnel"
      description="Define at least two sequential steps to measure conversion."
      className="max-w-xl"
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Funnel name" htmlFor="funnel-name">
          <Input
            id="funnel-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Signup conversion"
            autoFocus
          />
        </Field>

        <div>
          <p className="mb-2 text-xs font-medium text-fg-muted">Steps</p>
          <div className="space-y-2">
            {steps.map((step, i) => (
              <div key={i} className="flex items-start gap-2 rounded-xl border border-border bg-surface-2/40 p-2.5">
                <span className="mt-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-2xs font-bold text-primary-fg">
                  {i + 1}
                </span>
                <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_7rem]">
                  <Input
                    value={step.name}
                    onChange={(e) => setStep(i, { name: e.target.value })}
                    placeholder="Step name"
                  />
                  <Select value={step.kind} onChange={(e) => setStep(i, { kind: e.target.value as StepDraft['kind'] })}>
                    <option value="pageview">Pageview</option>
                    <option value="event">Event</option>
                  </Select>
                  <Input
                    className="sm:col-span-2 font-mono text-xs"
                    value={step.matchValue}
                    onChange={(e) => setStep(i, { matchValue: e.target.value })}
                    placeholder={step.kind === 'pageview' ? '/pricing' : 'signup_completed'}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSteps((s) => s.filter((_, idx) => idx !== i))}
                  disabled={steps.length <= 2}
                  className="mt-1.5 rounded-lg p-1.5 text-fg-subtle transition-colors hover:bg-negative/10 hover:text-negative disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                  aria-label="Remove step"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2"
            onClick={() => setSteps((s) => [...s, emptyStep()])}
          >
            <Plus className="h-4 w-4" /> Add step
          </Button>
        </div>

        {create.isError && (
          <p className="text-sm text-negative" role="alert">
            {(create.error as Error).message}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending} disabled={!valid}>
            Create funnel
          </Button>
        </div>
      </form>
    </Modal>
  );
}

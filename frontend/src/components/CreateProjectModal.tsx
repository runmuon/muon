import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { Input, Field } from './ui/Input';
import { useCreateWebsite } from '@/api/hooks';

export function CreateProjectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const navigate = useNavigate();
  const create = useCreateWebsite();

  const reset = () => {
    setName('');
    setDomain('');
    create.reset();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const site = await create.mutateAsync({ name: name.trim(), domain: domain.trim() || undefined });
    reset();
    onClose();
    navigate(`/websites/${site.id}/overview`);
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="New project"
      description="Track a website, app, or service."
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Project name" htmlFor="proj-name">
          <Input
            id="proj-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="My website"
            autoFocus
            required
          />
        </Field>
        <Field label="Domain" htmlFor="proj-domain" hint="Optional — used for context and the tracking snippet.">
          <Input
            id="proj-domain"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="example.com"
          />
        </Field>
        {create.isError && (
          <p className="text-sm text-negative" role="alert">
            {(create.error as Error).message}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending} disabled={!name.trim()}>
            Create project
          </Button>
        </div>
      </form>
    </Modal>
  );
}

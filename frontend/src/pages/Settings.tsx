import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, Copy, Trash2, TriangleAlert } from 'lucide-react';
import { useWebsite, useUpdateWebsite, useDeleteWebsite } from '@/api/hooks';
import { PageHeader } from '@/components/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Field } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-xl border border-border bg-surface-2/60 p-4 pr-14 font-mono text-xs leading-relaxed text-fg">
        <code>{code}</code>
      </pre>
      <button
        onClick={copy}
        className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1.5 text-xs font-medium text-fg-muted transition-colors hover:text-fg cursor-pointer"
        aria-label="Copy snippet"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-positive" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

export function SettingsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const website = useWebsite(id);
  const update = useUpdateWebsite(id!);
  const del = useDeleteWebsite();

  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [saved, setSaved] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (website.data) {
      setName(website.data.name);
      setDomain(website.data.domain ?? '');
    }
  }, [website.data]);

  const host = website.data?.domain ? `https://${website.data.domain}` : 'https://analytics.example.com';
  const snippet = `<script defer
  src="${host}/tracker.js"
  data-website-id="${id}"
  data-track-errors="true"></script>`;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    await update.mutateAsync({ name: name.trim(), domain: domain.trim() });
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  const remove = async () => {
    await del.mutateAsync(id!);
    navigate('/', { replace: true });
  };

  const dirty = website.data && (name.trim() !== website.data.name || domain.trim() !== (website.data.domain ?? ''));

  return (
    <div className="space-y-5">
      <PageHeader title="Settings" description="Manage this project and its tracking snippet." />

      {website.isLoading ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Project details */}
          <Card className="p-5">
            <CardHeader title="Project details" className="px-0 pt-0" />
            <form onSubmit={save} className="mt-4 space-y-4">
              <Field label="Project name" htmlFor="s-name">
                <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} required />
              </Field>
              <Field label="Domain" htmlFor="s-domain" hint="Used for the tracking snippet host.">
                <Input id="s-domain" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" />
              </Field>
              <div className="flex items-center gap-3 pt-1">
                <Button type="submit" loading={update.isPending} disabled={!dirty}>
                  Save changes
                </Button>
                {saved && (
                  <span className="flex items-center gap-1 text-sm text-positive">
                    <Check className="h-4 w-4" /> Saved
                  </span>
                )}
              </div>
            </form>
          </Card>

          {/* Metadata */}
          <Card className="p-5">
            <CardHeader title="Project info" className="px-0 pt-0" />
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-fg-muted">Project ID</dt>
                <dd className="font-mono text-xs text-fg">{id}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-fg-muted">Kind</dt>
                <dd>
                  <Badge tone="primary">{website.data?.kind}</Badge>
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-fg-muted">Created</dt>
                <dd className="text-fg">
                  {website.data && new Date(website.data.createdAt).toLocaleDateString()}
                </dd>
              </div>
            </dl>
          </Card>

          {/* Tracking snippet */}
          <Card className="p-5 lg:col-span-2">
            <CardHeader
              title="Tracking snippet"
              subtitle="Add this to the <head> of your site to start collecting analytics and browser errors."
              className="px-0 pt-0"
            />
            <div className="mt-4">
              <CodeBlock code={snippet} />
              <p className="mt-3 text-xs text-fg-muted">
                Track custom events from your app with{' '}
                <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.7rem] text-fg">
                  muon.track('checkout_started', {'{'} cartValue: 12800, currency: 'USD' {'}'})
                </code>
                .
              </p>
            </div>
          </Card>

          {/* Danger zone */}
          <Card className="border-negative/30 p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-negative/10 text-negative">
                  <TriangleAlert className="h-[1.15rem] w-[1.15rem]" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-fg">Delete project</p>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    Permanently remove this project and all of its analytics, events and errors. This cannot be undone.
                  </p>
                </div>
              </div>
              <Button variant="danger" onClick={() => setConfirmOpen(true)}>
                <Trash2 className="h-4 w-4" /> Delete
              </Button>
            </div>
          </Card>
        </div>
      )}

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Delete this project?"
        description={`"${website.data?.name}" and all its data will be permanently removed.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={del.isPending} onClick={remove}>
              Delete project
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-muted">
          This will delete all pageviews, events, funnels and error data for this project. There is no way to recover it.
        </p>
      </Modal>
    </div>
  );
}

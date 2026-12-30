import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, KeyRound, RefreshCw, X } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import Combobox, { type ComboOption } from '@/components/ui/combobox'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'
import { cn } from '@/lib/utils'

/* Settings > AI: provider, model and key for the Ask Keepit assistant. */

type Provider = { id: string; label: string; base_url: string; models: string[] }
type AiSettings = { provider: string; provider_label: string; base_url: string; model: string; has_key: boolean; ready: boolean }
type ModelList = { models: string[]; recommended?: string[]; source: 'live' | 'static'; message: string | null }

const PROVIDER_HINTS: Record<string, string> = {
  openai: 'GPT models', gemini: 'Gemini models', anthropic: 'Claude models', xai: 'Grok models', mistral: 'Mistral models',
  deepseek: 'DeepSeek chat and reasoner', groq: 'Fast open models', openrouter: 'Many providers, one key', custom: 'Any OpenAI-compatible URL',
}

export default function AiSettings() {
  const { data, refetch } = useQuery({ queryKey: ['ai-settings'], queryFn: async () => (await api.get('/settings/ai')).data as AiSettings })
  const { data: providers = [] } = useQuery({ queryKey: ['ai-providers'], queryFn: async () => (await api.get('/settings/ai/providers')).data as Provider[], staleTime: Infinity })
  const [provider, setProvider] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [key, setKey] = useState('')
  const [replacing, setReplacing] = useState(false)
  const [models, setModels] = useState<ModelList | null>(null)
  const [loadingModels, setLoadingModels] = useState(false)
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState<'save' | 'test' | null>(null)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  useEffect(() => {
    if (data) { setProvider(data.provider); setBaseUrl(data.provider === 'custom' ? data.base_url : ''); setModel(data.model); setKey(''); setReplacing(!data.has_key) }
  }, [data])

  const current = providers.find((p) => p.id === provider)
  const isCustom = provider === 'custom'
  const customUnsaved = isCustom && (data?.provider !== 'custom' || baseUrl.trim().replace(/\/+$/, '') !== data?.base_url)
  const pasted = key.trim()
  // A saved key belongs to the provider it was entered for; another one needs its own.
  const hasKey = !!data?.has_key && provider === data.provider && !customUnsaved

  // Live model list for the chosen provider (debounced while a key is being pasted).
  useEffect(() => {
    if (!provider || customUnsaved) { setModels(null); return }
    let live = true
    const t = setTimeout(() => {
      setLoadingModels(true)
      api.post('/settings/ai/models', { provider, ...(pasted ? { api_key: pasted } : {}) })
        .then((r) => { if (live) setModels(r.data as ModelList) })
        .catch(() => { if (live) setModels(null) })
        .finally(() => { if (live) setLoadingModels(false) })
    }, pasted ? 600 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [provider, pasted, customUnsaved, reload])

  const modelOptions: ComboOption[] = useMemo(() => {
    const ids = models?.models.length ? models.models : current?.models ?? []
    const recommended = new Set(models?.recommended ?? current?.models ?? [])
    const list = ids.map((m) => ({ value: m, label: m, sublabel: recommended.has(m) ? 'Recommended' : undefined }))
    return model && !ids.includes(model) ? [{ value: model, label: model, sublabel: 'custom' }, ...list] : list
  }, [models, current, model])

  const choose = (id: string) => {
    if (id === provider) return
    const next = providers.find((p) => p.id === id)
    setProvider(id); setResult(null); setModels(null)
    setModel(id === data?.provider ? data.model : next?.models[0] ?? '')
    if (id === 'custom' && data?.provider === 'custom') setBaseUrl(data.base_url)
  }
  const body = () => ({ provider, base_url: isCustom ? baseUrl.trim() : '', model: model.trim(), ...(pasted ? { api_key: pasted } : {}) })
  const save = () => {
    setBusy('save')
    api.put('/settings/ai', body())
      .then(() => { toast.success('AI settings saved'); setKey(''); refetch() })
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setBusy(null))
  }
  const removeKey = () => api.put('/settings/ai', { ...body(), api_key: '' })
    .then(() => { toast.success('API key removed'); refetch() }).catch((e) => toast.error(errorMessage(e)))
  const test = () => {
    setBusy('test'); setResult(null)
    api.post('/settings/ai/test', { provider, model: model.trim(), ...(pasted ? { api_key: pasted } : {}) })
      .then((r) => setResult(r.data))
      .catch((e) => setResult({ ok: false, message: errorMessage(e) }))
      .finally(() => setBusy(null))
  }
  const dirty = !!data && (provider !== data.provider || model.trim() !== data.model || !!pasted || (isCustom && customUnsaved))

  return (
    <Card><CardContent className="space-y-5 p-4">
      <p className="text-sm text-gray-500">Powers open-ended questions in the Ask Keepit assistant. Built-in answers work without it. Users need the <code>assistant.use</code> permission.</p>

      <div className="space-y-2">
        <p className="text-xs font-medium text-gray-600">Provider</p>
        <div role="radiogroup" aria-label="AI provider" className="grid gap-2 min-[420px]:grid-cols-2 sm:grid-cols-3">
          {providers.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={provider === p.id} onClick={() => choose(p.id)}
              className={cn('press flex items-start gap-2 rounded-xl border px-3 py-2.5 text-left transition',
                provider === p.id ? 'border-primary bg-primary-soft ring-1 ring-primary' : 'bg-white hover:border-gray-300 hover:bg-gray-50')}>
              <span className={cn('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border', provider === p.id ? 'border-primary bg-primary text-primary-foreground' : 'border-gray-300')}>
                {provider === p.id && <Check className="h-3 w-3" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-gray-900">{p.label}</span>
                <span className="block truncate text-[11px] text-gray-500">{PROVIDER_HINTS[p.id] ?? ''}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {isCustom && (
        <Field label="Base URL" hint="The OpenAI-compatible API root, ending before /chat/completions. Save it to load models and test.">
          <Input value={baseUrl} placeholder="https://llm.example.com/v1" onChange={(e) => setBaseUrl(e.target.value)} />
        </Field>
      )}

      {provider && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-gray-600">Model</span>
            {!customUnsaved && (
              <button type="button" className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-primary disabled:opacity-50" disabled={loadingModels} onClick={() => setReload((n) => n + 1)}>
                <RefreshCw className={cn('h-3 w-3', loadingModels && 'animate-spin')} />Refresh list
              </button>
            )}
          </div>
          <Combobox options={modelOptions} value={model || null} allowCustom onChange={(v) => setModel(v ?? '')}
            placeholder="Choose or type a model id" searchPlaceholder="Search or type a model id" emptyText="Type a model id to use it" />
          <p className="text-[11px] text-gray-400">
            {loadingModels ? 'Loading models from the provider…'
              : models?.source === 'live' ? `${models.models.length} chat models available to this key, recommended ones first.`
                : models?.message ?? (customUnsaved ? 'Save the base URL to load models.' : 'Recommended models. Add your key to see every model it can use, or type any model id.')}
          </p>
        </div>
      )}

      {provider && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-gray-600">API key</span>
          {hasKey && !replacing ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-gray-50 px-3 py-2 text-sm">
              <KeyRound className="h-4 w-4 text-gray-400" />
              <span className="flex-1 text-gray-700">A key is saved and encrypted. It is never shown again.</span>
              <Button size="sm" variant="outline" onClick={() => setReplacing(true)}>Replace key</Button>
              <Button size="sm" variant="ghost" className="text-red-600" onClick={removeKey}>Remove</Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Input type="password" autoComplete="off" spellCheck={false} aria-label="API key" placeholder={`Paste your ${current?.label.replace(/ \(.*\)$/, '') ?? ''} API key`}
                value={key} onChange={(e) => setKey(e.target.value)} />
              {hasKey && <Button variant="ghost" onClick={() => { setKey(''); setReplacing(false) }}>Cancel</Button>}
            </div>
          )}
        </div>
      )}

      {result && (
        <p role="status" className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-sm', result.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700')}>
          {result.ok ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}{result.message}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={cn('inline-flex items-center gap-1.5 text-sm', data?.ready ? 'text-green-700' : 'text-gray-500')}>
          <span className={cn('h-2 w-2 rounded-full', data?.ready ? 'bg-green-500' : 'bg-gray-300')} />
          {data?.ready ? `Ready: ${data.provider_label}, ${data.model}` : 'Not configured'}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!!busy || !provider || !model.trim() || customUnsaved || (!pasted && !hasKey)} onClick={test}>
            {busy === 'test' ? 'Testing…' : 'Test connection'}
          </Button>
          <Button disabled={!!busy || !dirty || !provider || (isCustom && !baseUrl.trim())} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </CardContent></Card>
  )
}

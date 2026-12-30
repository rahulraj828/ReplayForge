import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Clock, Plus, Send, Trash2 } from 'lucide-react';
import {
  createSchedule,
  createWebhook,
  deleteSchedule,
  deleteWebhook,
  extractErrorMessage,
  getEnvironments,
  getSchedules,
  getWebhooks,
  testWebhooks,
  toggleSchedule,
  toggleWebhook,
} from '../api/client';
import type { AlertWebhook, EnvironmentItem, ScheduleItem } from '../types';

export function AutomationPage() {
  const [webhooks, setWebhooks] = useState<AlertWebhook[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [envs, setEnvs] = useState<EnvironmentItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whChannel, setWhChannel] = useState('generic');

  const [scName, setScName] = useState('');
  const [scInterval, setScInterval] = useState(60);
  const [scEnvId, setScEnvId] = useState('');

  async function load() {
    try {
      const [wh, sc, ev] = await Promise.all([getWebhooks(), getSchedules(), getEnvironments()]);
      setWebhooks(wh);
      setSchedules(sc);
      setEnvs(ev);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleAddWebhook(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await createWebhook({ name: whName, url: whUrl, channelType: whChannel });
      setWhName('');
      setWhUrl('');
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  async function handleTestAlerts() {
    setError(null);
    setNotice(null);
    try {
      await testWebhooks();
      setNotice('Test regression alert dispatched to all enabled webhooks.');
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  async function handleAddSchedule(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await createSchedule({
        name: scName,
        intervalMinutes: Number(scInterval),
        environmentId: scEnvId || undefined,
      });
      setScName('');
      setScInterval(60);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-white">Automation &amp; Alerts</h2>
        <p className="text-sm text-slate-400">
          Send Slack, Discord, or generic webhook alerts on PASSED -&gt; FAILED flips and schedule recurring suites.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-indigo-400" />
              Webhook Alerts
            </h3>
            <button
              onClick={() => void handleTestAlerts()}
              disabled={webhooks.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200"
            >
              <Send className="w-3 h-3" /> Send Test
            </button>
          </div>

          <form onSubmit={(e) => void handleAddWebhook(e)} className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <input
                required
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                placeholder="Alert name"
                className="col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
              />
              <select
                value={whChannel}
                onChange={(e) => setWhChannel(e.target.value)}
                className="rounded-lg bg-slate-950 border border-slate-700 px-2 py-2 text-xs text-white"
              >
                <option value="generic">Generic</option>
                <option value="slack">Slack</option>
                <option value="discord">Discord</option>
              </select>
            </div>
            <div className="flex gap-2">
              <input
                required
                value={whUrl}
                onChange={(e) => setWhUrl(e.target.value)}
                placeholder="https://hooks.slack.com/..."
                className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {webhooks.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No webhooks configured.</p>
            ) : (
              webhooks.map((wh) => (
                <div
                  key={wh.id}
                  className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">{wh.name}</span>
                      <span className="uppercase text-[10px] font-mono text-indigo-300">
                        {wh.channel_type}
                      </span>
                    </div>
                    <p className="font-mono text-slate-400 truncate text-[11px]">{wh.url}</p>
                  </div>
                  <button
                    onClick={() => void toggleWebhook(wh.id, !wh.enabled).then(load)}
                    className={`px-2 py-1 rounded text-[10px] font-semibold border ${
                      wh.enabled
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    {wh.enabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    onClick={() => void deleteWebhook(wh.id).then(load)}
                    className="p-1 text-slate-400 hover:text-rose-400"
                    aria-label="Delete webhook"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-400" />
            Scheduled Regression Runs
          </h3>

          <form onSubmit={(e) => void handleAddSchedule(e)} className="space-y-2.5">
            <input
              required
              value={scName}
              onChange={(e) => setScName(e.target.value)}
              placeholder="Schedule name (e.g. Hourly Orders Check)"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
            />
            <div className="flex flex-wrap gap-2">
              <input
                type="number"
                min={1}
                value={scInterval}
                onChange={(e) => setScInterval(Number(e.target.value))}
                className="w-28 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                title="Interval in minutes"
              />
              <span className="self-center text-xs text-slate-400">min</span>
              <select
                value={scEnvId}
                onChange={(e) => setScEnvId(e.target.value)}
                className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-white"
              >
                <option value="">Default URLs</option>
                {envs.map((env) => (
                  <option key={env.id} value={env.id}>
                    Env: {env.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {schedules.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No schedules configured.</p>
            ) : (
              schedules.map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-white">{s.name}</p>
                    <p className="text-[11px] font-mono text-slate-400">
                      Every {s.interval_minutes} min | Last: {s.last_status ?? 'PENDING'}
                      {s.last_run_at ? ` (${new Date(s.last_run_at).toLocaleTimeString()})` : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => void toggleSchedule(s.id, !s.enabled).then(load)}
                    className={`px-2 py-1 rounded text-[10px] font-semibold border ${
                      s.enabled
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    {s.enabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    onClick={() => void deleteSchedule(s.id).then(load)}
                    className="p-1 text-slate-400 hover:text-rose-400"
                    aria-label="Delete schedule"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
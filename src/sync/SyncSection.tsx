import { useState } from 'react';
import {
  DEFAULT_DIR,
  disconnectSync,
  githubFor,
  saveSyncConfig,
  syncNow,
  usePendingFiles,
  useSyncConfig,
  useSyncState,
  useSyncStatus,
  type SyncConfig,
} from './engine';
import { parseRepo } from './github';
import { fromIso } from '../lib/time';
import { tr } from '../i18n';
import { dateTimeText } from '../i18n/dates';
import { lastExportAt, usePersisted } from './local';

export function SyncSection() {
  const cfg = useSyncConfig();
  const [editing, setEditing] = useState(false);
  if (cfg === undefined) return null;
  return (
    <section id="sync">
      <h2>{tr("GitHub 同步")}</h2>
      {!cfg && !editing ? (
        <LocalPanel onConnect={() => setEditing(true)} />
      ) : !cfg || editing ? (
        <SyncForm initial={cfg} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
      ) : (
        <SyncPanel cfg={cfg} onEdit={() => setEditing(true)} />
      )}
    </section>
  );
}

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
const NEW_REPO_URL = 'https://github.com/new';

/** 还没连接：说明本机模式能直接用，给出持久存储状态、上次备份，以及连接 GitHub 的步骤 */
function LocalPanel({ onConnect }: { onConnect: () => void }) {
  const { persisted, request } = usePersisted();
  const exported = lastExportAt();
  return (
    <>
      <p className="notice is-warn">
        {tr("现在是本机模式：不连接也能正常使用，数据保存在这个浏览器里。换设备、换浏览器或清理浏览器数据后就看不到了，所以建议连接同步，或定期导出备份。")}
      </p>
      <dl className="kv">
        <dt>{tr("持久存储")}</dt>
        <dd>
          {persisted === true
            ? tr("已授予，浏览器不会在空间紧张时自动清理")
            : persisted === false
              ? tr("未授予，空间紧张时浏览器可能清理数据")
              : tr("这个浏览器查不到")}
          {persisted === false && (
            <>
              {' '}
              <button type="button" className="btn is-small" onClick={() => void request()}>{tr("申请")}</button>
            </>
          )}
        </dd>
        <dt>{tr("上次导出备份")}</dt>
        <dd>{exported ? dateTimeText(exported) : tr("从未（在上面的“数据”里导出）")}</dd>
      </dl>
      <details className="sync-guide">
        <summary>{tr("怎样连接 GitHub 同步（约 3 分钟）")}</summary>
        <ol>
          <li>
            {tr("在 GitHub 上新建一个私有仓库，例如 yourname/data（可以和别的应用共用）：")}{' '}
            <a href={NEW_REPO_URL} target="_blank" rel="noreferrer">github.com/new</a>
          </li>
          <li>
            {tr("新建一个 Fine-grained 令牌：")}{' '}
            <a href={TOKEN_URL} target="_blank" rel="noreferrer">{tr("打开令牌页面")}</a>
          </li>
          <li>{tr("Repository access 选 Only select repositories，只勾这个仓库；Permissions 里把 Contents 设为 Read and write，其他不用开。")}</li>
          <li>{tr("生成后复制令牌（github_pat_ 开头，只显示一次），和 owner/repo 一起填到下一步。")}</li>
          <li>{tr("保存后点“立即同步”：本机已有的数据会推到仓库。其他设备连接同一个仓库再同步，就能拿到同样的数据。")}</li>
        </ol>
      </details>
      <div className="row">
        <button type="button" className="btn is-primary" onClick={onConnect}>{tr("连接 GitHub 仓库")}</button>
      </div>
    </>
  );
}

function SyncForm({
  initial,
  onDone,
  onCancel,
}: {
  initial: SyncConfig | null;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [repo, setRepo] = useState(initial?.repo ?? '');
  const [dir, setDir] = useState(initial?.dir ?? DEFAULT_DIR);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    const parsed = parseRepo(repo);
    if (!parsed) return setError(tr("仓库格式应为 owner/repo，例如 yourname/data"));
    const tok = token.trim() || initial?.token || '';
    if (!tok) return setError(tr("请填写令牌"));
    setBusy(true);
    try {
      const info = await githubFor({ repo, token: tok }).getRepo();
      if (!info.private) {
        setError(tr("这是一个公开仓库。时间记录属于私人数据，TimeEncre 拒绝同步到公开仓库，请换成私有仓库。"));
        return;
      }
      await saveSyncConfig({
        repo: `${parsed.owner}/${parsed.repo}`,
        branch: info.default_branch,
        dir: dir.trim().replace(/^\/+|\/+$/g, '') || DEFAULT_DIR,
        token: tok,
        autoSync: initial?.autoSync ?? false,
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="hint">
        {tr("数据会以 JSON 文件写入私有仓库的数据目录，每次同步是一个提交。只会改动这个目录，仓库里的其他文件不受影响。")}
      </p>
      <label className="field">
        <span className="field-label">{tr("私有数据仓库")}</span>
        <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/repo" autoComplete="off" spellCheck={false} />
      </label>
      <label className="field">
        <span className="field-label">{tr("数据目录")}</span>
        <input value={dir} onChange={(e) => setDir(e.target.value)} spellCheck={false} />
      </label>
      <label className="field">
        <span className="field-label">{tr("Fine-grained 令牌")}</span>
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={initial ? tr("已保存，留空则不修改") : 'github_pat_…'}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <p className="hint">
        {tr("令牌只授权这一个仓库、只开 Contents: Read and write。它保存在这台设备的浏览器里，不会随备份导出。 注意它能读写整个仓库，不只是数据目录。")}
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="row">
        <button type="button" className="btn is-primary" disabled={busy} onClick={save}>
          {busy ? tr("正在检查…") : tr("检查并保存")}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>{tr("取消")}</button>
        )}
      </div>
    </>
  );
}

function SyncPanel({ cfg, onEdit }: { cfg: SyncConfig; onEdit: () => void }) {
  const status = useSyncStatus();
  const state = useSyncState();
  const pending = usePendingFiles();
  const [confirmOff, setConfirmOff] = useState(false);
  const repoUrl = `https://github.com/${cfg.repo}`;

  return (
    <>
      <dl className="kv">
        <dt>{tr("仓库")}</dt>
        <dd>
          <a href={`${repoUrl}/tree/${encodeURIComponent(cfg.branch)}/${cfg.dir}`} target="_blank" rel="noreferrer">
            {cfg.repo}/{cfg.dir}
          </a>
          {tr("（分支 {0}）", cfg.branch)}
        </dd>
        <dt>{tr("上次同步")}</dt>
        <dd>
          {state?.lastSyncAt ? dateTimeText(fromIso(state.lastSyncAt)) : tr("尚未同步")}
          {state?.lastCommit && (
            <>
              {tr("，")}
              <a href={`${repoUrl}/commit/${state.lastCommit}`} target="_blank" rel="noreferrer">
                {tr("查看提交")}
              </a>
            </>
          )}
        </dd>
        <dt>{tr("待同步")}</dt>
        <dd>{pending == null ? '…' : pending === 0 ? tr("没有") : tr("{0} 个文件", pending)}</dd>
      </dl>
      {status.phase === 'error' && <p className="form-error" role="alert">{status.message}</p>}
      {status.phase === 'ok' && <p className="notice" role="status">{status.message}</p>}
      <div className="row">
        <button type="button" className="btn is-primary" disabled={status.phase === 'syncing'} onClick={() => void syncNow().catch(() => undefined)}>
          {status.phase === 'syncing' ? tr("正在同步…") : tr("立即同步")}
        </button>
        <button type="button" className="btn" onClick={onEdit}>{tr("修改设置")}</button>
        {confirmOff ? (
          <button type="button" className="btn is-danger" onClick={() => void disconnectSync()}>{tr("确认断开")}</button>
        ) : (
          <button type="button" className="btn is-ghost-danger" onClick={() => setConfirmOff(true)}>{tr("断开")}</button>
        )}
      </div>
      {confirmOff && <p className="hint">{tr("断开只删除这台设备上的仓库设置和令牌，本地数据和仓库里的数据都保留。")}</p>}
      <label className="toggle" style={{ marginTop: '1.25rem' }}>
        <input type="checkbox" checked={cfg.autoSync} onChange={(e) => void saveSyncConfig({ ...cfg, autoSync: e.target.checked })} />
        <span>
          {tr("自动同步")}
          <small>{tr("打开 app 时、有改动后约一分钟、切到后台时各同步一次")}</small>
        </span>
      </label>
    </>
  );
}

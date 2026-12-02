import { useEffect, useState, type CSSProperties } from 'react';
import { useRecord, useSettings, useTypeMap, useTypes } from '../../db/hooks';
import { TagPicker } from '../../ui/fields';
import { updateSettings } from '../../db/actions';
import { useNow } from '../../ui/hooks';
import { formatClock, formatHm, recordSpans, totalMs } from '../../lib/time';
import { endSound, notificationSupported, phaseSound, requestNotificationPermission, unlockAudio } from '../../lib/notify';
import { autoBreak, autoFocus, durationMs, linkedTags, remainingMs, type Phase } from '../../pomodoro/machine';
import {
  adoptRecord,
  pausePomo,
  resetPomo,
  settleNow,
  skipPomo,
  startPomo,
  switchPhase,
  useOrphanRecords,
  usePomo,
} from '../../pomodoro/store';
import { stopRecord } from '../../db/actions';
import { PomoRing } from './PomoRing';
import { tr } from '../../i18n';

const PHASES: Array<[Phase, string]> = [
  ['work', tr("专注")],
  ['short', tr("短休")],
  ['long', tr("长休")],
];

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export function PomodoroPage() {
  const pomo = usePomo();
  const settings = useSettings();
  const types = useTypes();
  const typeMap = useTypeMap();
  const [perm, setPerm] = useState(() => (notificationSupported() ? Notification.permission : 'unsupported'));
  const orphans = useOrphanRecords(pomo);
  // 只有在倒计时、或有未接管的记录在计时时才需要每 250ms 刷新；空闲 / 暂停时数字不变
  const ticking = pomo?.status === 'running' || !!orphans?.some((r) => r.state === 'running');
  const now = useNow(250, ticking);
  const current = useRecord(pomo?.recordId ?? '');

  useEffect(() => {
    void settleNow({ alert: false });
  }, []);

  if (!pomo || !settings || !types || !typeMap) return null;
  const cfg = settings.pomodoro;
  const total = durationMs(pomo.phase, cfg);
  const left = remainingMs(pomo, cfg, now);
  const frac = total ? 1 - left / total : 0;
  // 正在进行的专注优先显示它实际关联记录的类型（例如接管来的记录），否则显示设置里选的类型
  const currentType = current && !current.deleted ? typeMap.get(current.typeId) : undefined;
  const linked = currentType ?? (cfg.linkedTypeId ? typeMap.get(cfg.linkedTypeId) : undefined);
  const isWork = pomo.phase === 'work';
  const color = isWork ? linked?.color ?? 'var(--accent)' : 'var(--ok)';
  const nth = Math.min(pomo.done + (isWork ? 1 : 0), cfg.cyclesBeforeLong);

  // 进行中（含暂停）时活动和时长锁定，改了会和正在走的这一段对不上；其余设置随时可改
  const locked = pomo.status !== 'idle';
  const lockCls = locked ? 'field is-locked' : 'field';
  const lockMark = locked ? <span className="lock-mark" title={tr("进行中不能修改，重置后可改")}> 🔒</span> : null;

  const setCfg = (patch: Partial<typeof cfg>) => void updateSettings({ pomodoro: { ...cfg, ...patch } });
  const num = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v) || min)));


  return (
    <div className="page pomodoro">
      <header className="page-head">
        <h1>Pomo</h1>
      </header>

      {orphans && orphans.length > 0 && (
        <div className="notice is-warn pomo-orphans" role="status">
          <p>
            {tr("有 {0} 条 Pomo 自动生成的记录正在计时，但没有关联到当前的 Pomo（可能是异常中断留下的，或来自另一台设备）。", orphans.length)}
          </p>
          <ul>
            {orphans.map((r) => {
              const t = typeMap.get(r.typeId);
              return (
                <li key={r.id}>
                  <span>
                    {tr("{0} · 已计时 {1}", `${t?.emoji ?? ''} ${t?.name ?? tr("未知活动")}`, formatClock(totalMs(recordSpans(r, now))))}
                    {r.state === 'paused' && tr("（已暂停）")}
                  </span>
                  <button
                    type="button"
                    className="btn is-small is-primary"
                    disabled={pomo.status !== 'idle'}
                    title={pomo.status !== 'idle' ? tr("先重置当前的 Pomo") : tr("Pomo 从这条记录已计时的进度继续")}
                    onClick={() => {
                      unlockAudio();
                      void adoptRecord(r.id);
                    }}
                  >
                    {tr("接管")}
                  </button>
                  <button type="button" className="btn is-small" onClick={() => void stopRecord(r.id)}>
                    {tr("停止这条记录")}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="pomo-layout">
        <section className="pomo-main" style={{ '--c': color } as CSSProperties}>
          <div className="tabs pomo-phases" role="tablist" aria-label={tr("阶段")}>
            {PHASES.map(([p, label]) => (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={pomo.phase === p}
                className={pomo.phase === p ? 'is-on' : undefined}
                disabled={pomo.status !== 'idle' && pomo.phase !== p}
                onClick={() => void switchPhase(p)}
              >
                {label}
              </button>
            ))}
          </div>

          <PomoRing
            phase={pomo.phase}
            status={pomo.status}
            frac={frac}
            color={color}
            label={isWork ? (linked ? `${linked.emoji} ${linked.name}` : tr("🍅 专注")) : pomo.phase === 'long' ? tr("☕ 长休") : tr("☕ 短休")}
            time={mmss(left)}
            sub={
              <>
                {tr("第 {0} / {1} 个", Math.max(1, nth), cfg.cyclesBeforeLong)}
                {pomo.status === 'paused' && tr(" · 已暂停")}
              </>
            }
            canReset={pomo.status !== 'idle' || pomo.done > 0}
            onStart={() => {
              unlockAudio();
              void startPomo();
            }}
            onPause={() => void pausePomo()}
            onEnd={() => void skipPomo()}
            onReset={() => void resetPomo()}
          />

          <p className="pomo-today">
            {tr("今天完成 {0} 个番茄", pomo.today.count)}
            {pomo.today.focusMs > 0 && tr("，专注 {0}", formatHm(pomo.today.focusMs))}
          </p>
        </section>

        <section className="pomo-settings">
          <h2>{tr("设置")}</h2>
          {locked && (
            <p className="notice pomo-lock-note" role="status">
              {tr("🔒 进行中：活动和时长已锁定，重置后才能改。其余设置随时生效，标签从下一段开始用。")}
            </p>
          )}
          <label className={lockCls}>
            <span className="field-label">{tr("专注时记录为")}{lockMark}</span>
            <select value={cfg.linkedTypeId ?? ''} onChange={(e) => setCfg({ linkedTypeId: e.target.value || null })} disabled={locked}>
              <option value="">{tr("不记录")}</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.emoji} {t.name}
                </option>
              ))}
            </select>
          </label>
          <TagPicker value={linkedTags(cfg)} onChange={(ids) => setCfg({ linkedTagIds: ids })} />
          <label className={lockCls}>
            <span className="field-label">{tr("休息时记录为")}{lockMark}</span>
            <select value={cfg.breakTypeId ?? ''} onChange={(e) => setCfg({ breakTypeId: e.target.value || null })} disabled={locked}>
              <option value="">{tr("不记录")}</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.emoji} {t.name}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">
            {tr("选了活动后，每段专注都会自动生成一条该活动的记录（备注“🍅 Pomo”），并带上这里选的标签；休息选了活动也一样（备注“☕ Pomo”），历史里就不会留下休息的空档。在底部的进行中栏暂停、继续、停止这条记录，Pomo 会跟着变。")}
          </p>
          <div className="pomo-grid">
            {(
              [
                ['workMin', tr("专注（分钟）"), 1, 180],
                ['shortBreakMin', tr("短休（分钟）"), 1, 60],
                ['longBreakMin', tr("长休（分钟）"), 1, 120],
                ['cyclesBeforeLong', tr("几个番茄后长休"), 1, 12],
              ] as const
            ).map(([k, label, min, max]) => (
              <label key={k} className={lockCls}>
                <span className="field-label">{label}{lockMark}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={min}
                  max={max}
                  value={cfg[k]}
                  disabled={locked}
                  onChange={(e) => setCfg({ [k]: num(e.target.value, min, max) })}
                />
              </label>
            ))}
          </div>
          <label className="toggle">
            <input type="checkbox" checked={autoBreak(cfg)} onChange={(e) => setCfg({ autoStartBreak: e.target.checked })} />
            <span>
              {tr("专注结束后自动开始休息")}
            </span>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={autoFocus(cfg)} onChange={(e) => setCfg({ autoStartFocus: e.target.checked })} />
            <span>
              {tr("休息结束后自动开始专注")}
              <small>{tr("两个都开就会一直循环，直到你暂停或重置")}</small>
            </span>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={cfg.sound} onChange={(e) => setCfg({ sound: e.target.checked })} />
            <span>
              {tr("提示音")}
              <small>{tr("进入专注、短休息、长休息时各有一种提示音（手动点开始也会响）；某一段结束而下一段没有自动开始时，响“专注结束”或“休息结束”的提示音。")}</small>
            </span>
          </label>
          <div className="row sound-preview">
            <span className="hint">{tr("试听：")}</span>
            {(
              [
                ['work', tr("进入专注")],
                ['short', tr("进入短休息")],
                ['long', tr("进入长休息")],
              ] as const
            ).map(([ph, label]) => (
              <button
                key={ph}
                type="button"
                className="btn is-small"
                onClick={() => {
                  unlockAudio();
                  phaseSound(ph);
                }}
              >
                ▶ {label}
              </button>
            ))}
            {(
              [
                ['work', tr("专注结束")],
                ['short', tr("休息结束")],
              ] as const
            ).map(([ph, label]) => (
              <button
                key={`end-${ph}`}
                type="button"
                className="btn is-small"
                onClick={() => {
                  unlockAudio();
                  endSound(ph);
                }}
              >
                ▶ {label}
              </button>
            ))}
          </div>
          {perm === 'unsupported' ? (
            <p className="hint">{tr("这个浏览器不支持系统通知。")}</p>
          ) : perm === 'granted' ? (
            <p className="hint">{tr("系统通知已开启。")}</p>
          ) : (
            perm === 'denied' ? (
              <p className="hint">{tr("系统通知已被浏览器禁止，需要在浏览器的网站设置里允许本站通知。")}</p>
            ) : (
              <button type="button" className="btn" onClick={async () => setPerm(await requestNotificationPermission())}>
                {tr("开启系统通知")}
              </button>
            )
          )}
          <p className="hint">
            {tr("页面在后台时，到点提醒依赖浏览器：电脑上基本准时；手机锁屏或浏览器被系统挂起时，提醒可能要等回到页面才出现。计时本身按时间戳计算，不会因此出错。")}
          </p>
        </section>
      </div>
    </div>
  );
}

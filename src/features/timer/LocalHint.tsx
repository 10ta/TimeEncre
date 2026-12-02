import { useState } from 'react';
import { useCounts } from '../../db/hooks';
import { useSyncConfig } from '../../sync/engine';
import { localHintDue, snoozeLocalHint } from '../../sync/local';
import { tr } from '../../i18n';

/** 本机模式的提醒：已经有记录、没连同步、两周内没导出过备份时出现；“暂不提醒”两周内不再出现 */
export function LocalHint() {
  const cfg = useSyncConfig();
  const counts = useCounts();
  const [due, setDue] = useState(() => localHintDue(Date.now()));
  if (cfg !== null || !counts || counts.records === 0 || !due) return null;
  return (
    <p className="notice is-warn local-hint" role="status">
      {tr("记录目前只保存在这个浏览器里，清理浏览器数据或换设备就会丢失。")}{' '}
      <a href="#/settings?s=sync">{tr("连接同步或导出备份 ›")}</a>{' '}
      <button
        type="button"
        className="btn is-small"
        onClick={() => {
          snoozeLocalHint();
          setDue(false);
        }}
      >
        {tr("两周内不再提醒")}
      </button>
    </p>
  );
}

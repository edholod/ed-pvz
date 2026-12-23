const table = 'edpvz_holding_archive';
const legacy = [['card:', 'edpvz-holding-archive:'], ['operation:', 'edpvz-withheld-archive:']];

export function createHoldingArchive(account, rest) {
  let owner, entries = new Set(), queue = Promise.resolve();
  function enqueue(task) {
    const next = queue.then(task);
    queue = next.catch(() => {});
    return next;
  }
  async function write(uid, keys, archived, importing = false) {
    for (let offset = 0; offset < keys.length; offset += 200) {
      if (account.user?.id !== uid) throw Error('Аккаунт изменился');
      const body = keys.slice(offset, offset + 200).map(entry_key => ({ user_id: uid, entry_key, archived }));
      await rest(table + '?on_conflict=user_id,entry_key', {
        method: 'POST',
        headers: { Prefer: 'resolution=' + (importing ? 'ignore' : 'merge') + '-duplicates,return=representation' },
        body: JSON.stringify(body)
      });
    }
  }
  async function importLocal(uid) {
    for (const [prefix, storagePrefix] of legacy) {
      const storageKey = storagePrefix + uid;
      let saved;
      try { saved = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { continue; }
      if (!Array.isArray(saved)) continue;
      const keys = [...new Set(saved.filter(id => typeof id === 'string').map(id => prefix + id))];
      await write(uid, keys, true, true);
      try { localStorage.removeItem(storageKey); } catch {}
    }
  }
  return {
    snapshot() { return account.user?.id===owner ? [...entries] : null; },
    restore(uid, keys) {
      if(account.user?.id===uid && Array.isArray(keys)){owner=uid;entries=new Set(keys)}
    },
    has(key) {
      return account.user?.id === owner && entries.has(key);
    },
    refresh() {
      const uid = account.user?.id;
      if (!uid) return Promise.resolve();
      return enqueue(async () => {
        if (account.user?.id !== uid) return;
        await importLocal(uid);
        const next = new Set();
        for (let offset = 0; ; offset += 500) {
          const rows = await rest(table + '?select=entry_key&user_id=eq.' + encodeURIComponent(uid)
            + '&archived=eq.true&order=entry_key.asc&limit=500&offset=' + offset);
          for (const { entry_key } of rows) next.add(entry_key);
          if (rows.length < 500) break;
        }
        if (account.user?.id === uid) {
          owner = uid;
          entries = next;
        }
      });
    },
    set(keys, archived) {
      const uid = account.user?.id;
      if (!uid) return Promise.reject(Error('Войдите в аккаунт'));
      return enqueue(async () => {
        await write(uid, keys, archived);
        if (account.user?.id !== uid) return;
        if (owner !== uid) {
          owner = uid;
          entries = new Set();
        }
        for (const key of keys) {
          if (archived) entries.add(key);
          else entries.delete(key);
        }
      });
    }
  };
}

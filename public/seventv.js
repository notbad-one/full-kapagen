const idPattern = /^(?:[\da-f]{24}|[0-9A-HJKMNP-TV-Z]{26})$/i;

export function sevenEmote({ id, name, data, flags } = {}) {
  if (typeof id !== "string" || !idPattern.test(id) || typeof name !== "string" || !name) return null;
  const files = Array.isArray(data?.host?.files) ? data.host.files : [];
  const webp = files.filter((file) => file.format === "WEBP" && /^\d+x\.webp$/.test(file.name));
  const file = webp.find((file) => file.name === "3x.webp") ?? webp.at(-1);
  return {
    name, id, overlay: Boolean(flags & 1 || data?.flags & 256), source: "seventv",
    url: `https://cdn.7tv.app/emote/${id}/${file?.name ?? "3x.webp"}`,
  };
}

export function sevenEventUrl(catalog) {
  const topics = new Set();
  for (const scope of [catalog?.global, catalog?.channel]) {
    if (typeof scope?.setId === "string" && idPattern.test(scope.setId)) {
      topics.add(`emote_set.*<object_id=${scope.setId}>`);
    }
  }
  const user = catalog?.channel?.userId;
  if (typeof user === "string" && idPattern.test(user)) topics.add(`user.*<object_id=${user}>`);
  return topics.size ? `https://events.7tv.io/v3@${encodeURIComponent([...topics].join(","))}` : "";
}

export function applySevenUpdate(catalog, change) {
  const setId = change?.id;
  if (!setId || !catalog) return;
  const scopes = [catalog.global, catalog.channel].filter((scope) => scope?.setId === setId);
  if (!scopes.length) return;

  const fields = (name) => Array.isArray(change[name]) ? change[name].filter((field) => field?.key === "emotes") : [];
  const updated = fields("updated");
  const upsert = [...updated, ...fields("pushed")].map(({ value }) => sevenEmote(value ?? {}));
  const remove = [...updated.map((field) => field.old_value), ...fields("pulled").map((field) => field.old_value ?? field.value)];
  if (fields("added").length || fields("removed").length ||
      upsert.some((item) => !item) || remove.some((item) => !item?.id || !item.name)) return "refresh";
  if (!upsert.length && !remove.length) return;

  for (const scope of scopes) {
    const items = new Map(scope.items.map((item) => [item.name, item]));
    for (const item of remove) {
      if (item?.name && items.get(item.name)?.id === item.id) items.delete(item.name);
    }
    for (const item of upsert) items.set(item.name, item);
    scope.items = [...items.values()];
  }
  return "updated";
}

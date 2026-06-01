function randomHex(bytes = 8) {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.getRandomValues) {
    const values = new Uint8Array(bytes);
    cryptoApi.getRandomValues(values);
    return Array.from(values, (value) => value.toString(16).padStart(2, "0")).join("");
  }

  let fallback = "";
  for (let index = 0; index < bytes; index += 1) {
    fallback += Math.floor(Math.random() * 256).toString(16).padStart(2, "0");
  }
  return fallback;
}

export function createId(prefix: string) {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  const randomPart = randomUuid ? randomUuid.replace(/-/g, "").slice(0, 12) : randomHex(6);
  return `${prefix}-${Date.now().toString(36)}-${randomPart}`;
}

import keytar from "keytar";
import { SecretNotFoundError } from "../utils/errors.js";

const SERVICE = "plaud-mac-sync";

export type SecretKey = "jwt" | "anthropic-key";

export async function saveSecret(key: SecretKey, value: string): Promise<void> {
  await keytar.setPassword(SERVICE, key, value);
}

export async function loadSecret(key: SecretKey): Promise<string> {
  const v = await keytar.getPassword(SERVICE, key);
  if (!v) throw new SecretNotFoundError(key);
  return v;
}

export async function tryLoadSecret(key: SecretKey): Promise<string | undefined> {
  const v = await keytar.getPassword(SERVICE, key);
  return v ?? undefined;
}

export async function deleteSecret(key: SecretKey): Promise<boolean> {
  return await keytar.deletePassword(SERVICE, key);
}

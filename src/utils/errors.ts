// カスタムエラークラス群。CLI の終了コードに直結するので雑に増やさないこと。

export class PlaudApiError extends Error {
  public readonly status: number;
  public readonly code: number | undefined;
  public readonly detail: unknown;

  constructor(message: string, opts: { status: number; code?: number; detail?: unknown }) {
    super(message);
    this.name = "PlaudApiError";
    this.status = opts.status;
    this.code = opts.code;
    this.detail = opts.detail;
  }
}

export class UnauthorizedError extends PlaudApiError {
  constructor(message = "JWT が無効または期限切れです") {
    super(message, { status: 401 });
    this.name = "UnauthorizedError";
  }
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export class SecretNotFoundError extends Error {
  constructor(key: string) {
    super(`Keychain に資格情報が見つかりません: ${key}`);
    this.name = "SecretNotFoundError";
  }
}

export class SyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncError";
  }
}

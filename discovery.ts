import { defaultModel, isClaudeModel, type CorrectionModel } from './src/models.ts';

export function cachedModels(discover: () => Promise<string[]>) {
  let last: string[] = [];
  let expires = 0;
  let pending: Promise<string[]> | undefined;
  return async () => {
    if (Date.now() < expires) return last;
    return pending ??= discover().then(models => {
      expires = Date.now() + 300000;
      last = models;
      return models;
    }).catch(() => {
      expires = Date.now() + 30000;
      return last;
    }).finally(() => { pending = undefined; });
  };
}

export function correctionModel(models: string[], remote: boolean, value: unknown): CorrectionModel | undefined {
  const id = !remote && value === undefined ? defaultModel : value;
  if (typeof id === 'string' && isClaudeModel(id) === remote && models.includes(id)) return id as CorrectionModel;
}

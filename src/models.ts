export const localModels = {
  'qwen3.5:9b': 'Qwen 3.5 9B',
  'qwen3.5:4b': 'Qwen 3.5 4B',
  'qwen4:35b-a3b': 'Qwen 4 35B',
  'qwen4:35b-a3b-nvfp4': 'Qwen 4 35B NVFP4',
};
export const claudeModels = {
  'claude-haiku-5-5': 'Haiku 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-opus-5-5': 'Opus 5.5',
};
export const defaultModel = 'qwen3.5:9b';
export type ClaudeModel = keyof typeof claudeModels;
export type CorrectionModel = keyof typeof localModels | ClaudeModel;

export function isClaudeModel(value: unknown): value is ClaudeModel {
  return typeof value === 'string' && Object.hasOwn(claudeModels,value);
}

export function correctionModel(remote: boolean, value: unknown): CorrectionModel | undefined {
  if (remote) return isClaudeModel(value) ? value : undefined;
  if (value === undefined) return defaultModel;
  return typeof value === 'string' && Object.hasOwn(localModels,value) ? value as keyof typeof localModels : undefined;
}

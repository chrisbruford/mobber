export const defaultModel = 'qwen3.5:9b';
export type ClaudeModel = `claude-${string}`;
export type CorrectionModel = ClaudeModel | `${string}:${string}`;

// A saved selection must keep its provider even while discovery is unavailable.
export function isClaudeModel(value: unknown): value is ClaudeModel {
  return typeof value === 'string' && /^claude-[a-z0-9][a-z0-9.-]*$/.test(value);
}

export function modelName(id: string) {
  if (isClaudeModel(id)) {
    return id.slice(7).replace(/-\d{8}$/,'').replace(/^(\w)/,c => c.toUpperCase())
      .replace(/-(\d+)-(\d{1,2})(?=-|$)/,' $1.$2').replaceAll('-',' ');
  }
  const qwen = /^qwen([\d.]+):(\d+b)(?:-a\d+b)?(-nvfp4)?$/.exec(id);
  if (!qwen) return id;
  return 'Qwen ' + qwen[1] + ' ' + qwen[2]!.toUpperCase() + (qwen[3] ? ' NVFP4' : '');
}
